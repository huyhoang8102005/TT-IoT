// ====================== MQTT GLOBAL CONNECT ======================
const mqttClient = mqtt.connect("ws://192.168.1.3:9001", {
  clientId: "web_client_" + Math.random(),
  clean: true,
  keepalive: 60,
});

mqttClient.on("connect", () => {
  console.log("MQTT Connected (global)");
});

// ====================== EVENT BUS ======================
export const MQTTEvents = {
  handlers: {},
  on(topic, fn) {
    if (!this.handlers[topic]) this.handlers[topic] = [];
    this.handlers[topic].push(fn);
  },
  emit(topic, data) {
    for (const key in this.handlers) {
      if (matchTopic(key, topic)) {
        this.handlers[key].forEach(fn => fn(data));
      }
    }
  }
};

// ====================== SIMPLE TOPIC MATCH ======================
function matchTopic(sub, topic) {
  if (sub === topic) return true;
  if (sub.endsWith("/+")) {
    return topic.startsWith(sub.replace("/+", ""));
  }
  return false;
}

// ====================== PUBLISH ======================
export function mqttPublish(topic, payload) {
  mqttClient.publish(topic, JSON.stringify(payload), { qos: 1 });
}

// ====================== SUBSCRIBE ======================
export function mqttSub(topic) {
  mqttClient.subscribe(topic, { qos: 1 });
}

// ====================== MESSAGE DISPATCH ======================
mqttClient.on("message", (topic, msg) => {
  let data = null;
  try {
    data = JSON.parse(msg.toString());
  } catch (e) {
    console.error("MQTT JSON parse error:", e);
  }
  MQTTEvents.emit(topic, data);
});
