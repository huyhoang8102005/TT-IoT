import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import paho.mqtt.client as mqtt
import firebase_admin
from firebase_admin import credentials, firestore

# ================= FIREBASE INIT =================
cred = credentials.Certificate("key.json")
firebase_admin.initialize_app(cred)
db = firestore.client()

# ================= MQTT CONFIG =================
MQTT_BROKER = "192.168.1.3"
MQTT_PORT = 1883

SUB_TOPICS = [
    # ===== DATA =====
    "plants/sensor/data",
    "plant/sensor/data",

    # ===== STATUS / ACK =====
    "plants/report/create/status",
    "plants/report/delete/status",
    "plant/report/control/motor/status",
    "plants/report/auto/status",
    "plant/report/water/status",
    "plant/report/control/water_all/status", 
    "plant/report/control/refill/status",
    "plant/report/schedule/soil/status",
    "plant/report/schedule/water/status",
    "plant/report/schedule/water_amount/status",
    "plants/report/auto_water/data",
]

# ================= MQTT CALLBACK =================
def on_connect(client, userdata, flags, rc):
    print("MQTT connected:", rc)
    for t in SUB_TOPICS:
        client.subscribe(t)

def on_message(client, userdata, msg):
    try:
        topic = msg.topic
        payload = msg.payload.decode(errors="ignore").strip()
        if not payload:
            print(f"Empty payload → ignore | topic={topic}")
            return

        if not payload.startswith("{"):
            print(f"Not JSON → ignore | topic={topic} | payload={repr(payload)}")
            return
        data = json.loads(msg.payload.decode())

        # ==================================================
        # CREATE PLANT
        # ==================================================
        if topic == "plants/report/create/status":
            if data.get("status") != "ok":
                return

            plant_id = data.get("plant_id")
            name = data.get("name")
            auto = data.get("auto", False)  

            if not plant_id or not name:
                print("Missing plant_id or name")
                return

            db.collection("plants").document(plant_id).set({
                "name": name,
                "auto": auto,
                "created_at": firestore.SERVER_TIMESTAMP
            })

            print(f"Created plant {plant_id} - {name}")

        # ==================================================
        # DELETE PLANT
        # ==================================================
        elif topic == "plants/report/delete/status":
            if data.get("status") != "ok":
                return

            plant_id = data.get("plant_id")
            if not plant_id:
                return

            # =========================
            # XÓA PLANT
            # =========================
            db.collection("plants").document(plant_id).delete()
            print(f"Deleted plant {plant_id}")

            # =========================
            # XÓA WATERING HISTORY
            # =========================
            histories = (
                db.collection("watering_history")
                .where("plantId", "==", plant_id)
                .stream()
            )

            deleted = 0
            for doc in histories:
                doc.reference.delete()
                deleted += 1

            print(f"Deleted {deleted} watering_history records for {plant_id}")

            # =========================
            # (OPTIONAL) XÓA SENSOR LOG
            # =========================
            sensor_logs = (
                db.collection("sensor_logs")
                .where("plantId", "==", plant_id)
                .stream()
            )

            for doc in sensor_logs:
                doc.reference.delete()

            print(f"Sensor logs cleared for {plant_id}")

        # ==================================================
        # AUTO ON / OFF
        # ==================================================
        elif topic == "plants/report/auto/status":
            if data.get("status") != "ok":
                return

            plant_id = data.get("plant_id")
            auto = data.get("auto")

            if not plant_id:
                return

            db.collection("plants").document(plant_id).update({
                "auto": auto
            })

            print(f"Auto {plant_id} → {auto}")

        # ==================================================
        # WATERING SUCCESS → LOG HISTORY
        # ==================================================
        elif topic == "plant/report/water/status":
            if data.get("status") != "ok":
                return

            plant_id = data.get("plant_id")
            soil = data.get("soil")
            volumn = data.get("volumn")  # 👈 LẤY NƯỚC CÒN LẠI

            if not plant_id or soil is None:
                print("Missing plant_id or soil")
                return

            # ================= LOG LỊCH SỬ TƯỚI =================
            db.collection("watering_history").add({
                "plantId": plant_id,
                "mode": data.get("mode", "manual"),
                "soil_after": soil,
                "timestamp": firestore.SERVER_TIMESTAMP
            })

            # ================= UPDATE SOIL SENSOR =================
            docs = (
                db.collection("sensor_logs")
                .where("plantId", "==", plant_id)
                .order_by("timestamp", direction=firestore.Query.DESCENDING)
                .limit(1)
                .stream()
            )

            latest_doc = None
            for d in docs:
                latest_doc = d
                break

            if latest_doc:
                latest_doc.reference.update({
                    "soil": soil,
                    "updatedBy": "water_ack"
                })
                print(f"Updated soil for {plant_id} → {soil}%")

            # ================= UPDATE WATER TANK =================
            if volumn is not None:
                db.collection("water_tank").document("main").set({
                    "remain": float(volumn),
                    "updatedAt": firestore.SERVER_TIMESTAMP
                }, merge=True)

                print(f"Water tank updated (water_once) → remain = {volumn} ml")
                
        # ==================================================
        # AUTO WATER DONE → LOG HISTORY
        # ==================================================
        elif topic == "plants/report/auto_water/data":
            if data.get("type") != "auto_water_done":
                return

            plant_id = data.get("id")
            soil = data.get("soil")

            if not plant_id or soil is None:
                print("auto_water_done missing plant id or soil")
                return

            # ===== GHI LỊCH SỬ TƯỚI (AUTO) =====
            db.collection("watering_history").add({
                "plantId": plant_id,
                "mode": "auto",
                "soil_after": soil,
                "timestamp": firestore.SERVER_TIMESTAMP
            })

            print(f"Auto water logged → {plant_id}, soil = {soil}%")
        # ==================================================
        # WATERING ALL SUCCESS 
        # ==================================================
        elif topic == "plant/report/control/water_all/status":
            db.collection("system_state").document("actions").update({
                "watering": False
            })
            if data.get("status") != "ok":
                return

            volumn = data.get("volumn")

            if volumn is not None:
                db.collection("water_tank").document("main").set({
                    "remain": float(volumn),
                    "updatedAt": firestore.SERVER_TIMESTAMP
                }, merge=True)

                print(f"Water tank updated (water_all) → remain = {volumn} ml")
            else:
                print("water_all_ack missing volumn")
        # ==================================================
        # REFILL 
        # ==================================================
        elif topic == "plant/report/control/refill/status":
            db.collection("system_state").document("actions").update({
                "refill": False
            })
            if data.get("status") != "ok":
                return

            volumn = data.get("volumn")

            if volumn is not None:
                db.collection("water_tank").document("main").set({
                    "remain": float(volumn),
                    "updatedAt": firestore.SERVER_TIMESTAMP
                }, merge=True)

                print(f"Water tank updated (refill) → remain = {volumn} ml")
            else:
                print("refill_ack missing volumn")
        # ==================================================
        # MOTOR
        # ==================================================
        elif topic == "plant/report/control/motor/status":
            if data.get("status") != "ok":
                return

            action = data.get("action")  # "Open" | "Close"
            is_open = True if action == "Open" else False

            db.collection("motor_state").document("greenhouse").set({
                "isOpen": is_open,
                "updatedAt": firestore.SERVER_TIMESTAMP,
                "source": "admin"
            })

            print(f"Motor state updated → {'OPEN' if is_open else 'CLOSE'}")
        # ==================================================
        # UPDATE TARGET MOISTURE
        # ==================================================
        elif topic == "plant/report/schedule/soil/status":
            if data.get("status") != "ok":
                return

            plant_id = data.get("plantId")
            moisture = data.get("targetMoisture")

            if not plant_id:
                return

            db.collection("plants").document(plant_id).update({
                "targetMoisture": moisture
            })

            print(f"Soil threshold {plant_id} → {moisture}")

        # ==================================================
        # UPDATE WATER AMOUNT
        # ==================================================
        elif topic == "plant/report/schedule/water/status":
            if data.get("status") != "ok":
                return

            plant_id = data.get("plantId")
            amount = data.get("waterAmount")

            if not plant_id:
                return

            db.collection("plants").document(plant_id).update({
                "waterAmount": amount
            })

            print(f"Water amount {plant_id} → {amount}")
        # ==================================================
        # SET WATER AMOUNT ACK
        # ==================================================
        elif topic == "plant/report/schedule/water_amount/status":
            if data.get("status") != "ok":
                return

            plant_id = data.get("plant_id")
            water_amount = data.get("water_amount")

            if not plant_id:
                print("Missing plant_id")
                return

            db.collection("plants").document(plant_id).update({
                "waterAmount": water_amount,
                "updated_at": firestore.SERVER_TIMESTAMP
            })

            print(f"Set water amount {plant_id} → {water_amount}")
        elif topic == "plants/sensor/data":
            # ==============================
            # 1️⃣ LƯU SENSOR HỆ THỐNG
            # ==============================
            db.collection("sensor_system_daily").add({
                "temp": data.get("temp"),
                "airHumidity": data.get("humi"),
                "light": data.get("lux"),
                "distance": data.get("dist"),
                "plantCount": data.get("p_count"),
                "timestamp": firestore.SERVER_TIMESTAMP
            })

            print("System sensor saved")

            # ==============================
            # 2️⃣ UPDATE WATER TANK
            # ==============================
            volumn = data.get("volumn")  # ml

            if volumn is not None:
                water_tank_ref = db.collection("water_tank").document("main")

                water_tank_ref.set({
                    "remain": float(volumn),      # nước còn lại
                    "capacity": 2520,             # dung tích bồn (fix cứng hoặc config)
                    "updatedAt": firestore.SERVER_TIMESTAMP
                }, merge=True)

                print(f"Water tank updated → remain = {volumn} ml")
            else:
                print("Payload không có field volumn")
        elif topic == "plant/sensor/data":
            plant_id = data.get("id")
            if not plant_id:
                print("Missing plant id")
                return

            db.collection("sensor_logs").add({
                "plantId": plant_id,
                "soil": data.get("soil"),  
                "th": data.get("th"),     
                "w": data.get("w"),        
                "timestamp": firestore.SERVER_TIMESTAMP
            })

            print(f"Sensor logged for {plant_id}")
    except Exception as e:
        print("Error:", e)

# ================= RUN =================
client = mqtt.Client()
client.on_connect = on_connect
client.on_message = on_message

client.connect(MQTT_BROKER, MQTT_PORT, 60)
client.loop_forever()
