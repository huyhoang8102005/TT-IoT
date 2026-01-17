require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
app.use(cors());
app.use(express.json());

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const chatModel = genAI.getGenerativeModel({
  model: "gemini-2.5-flash"
});

const model = genAI.getGenerativeModel({ 
    model: "gemini-2.5-flash",
    generationConfig: { responseMimeType: "application/json" }
});

app.post("/ai-suggest", async (req, res) => {
  try {
    const { plantName, soilMoisture, lightIntensity } = req.body;

    const prompt = `
Bạn là chuyên gia chăm sóc cây trồng thông minh.

Dữ liệu hiện tại:
- Tên cây: ${plantName}
- Độ ẩm đất hiện tại: ${soilMoisture}%
- Cường độ ánh sáng: ${lightIntensity}

Hãy đưa ra MỘT ĐOẠN GỢI Ý NGẮN GỌN cho người dùng, bao gồm:
- Nhận xét tình trạng cây
- Có nên tưới hay chưa
- Nếu tưới thì gợi ý ngưỡng độ ẩm phù hợp
- Không tự động áp dụng, chỉ là tư vấn

Trả về JSON đúng cấu trúc:
{
  "suggestion": "..."
}
`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    const json = JSON.parse(text);
    res.json(json);

  } catch (err) {
    res.status(500).json({
      error: "AI failed",
      suggestion:
        "Không thể phân tích dữ liệu lúc này. Bạn có thể kiểm tra lại độ ẩm đất và ánh sáng trước khi tưới."
    });
  }
});

app.post("/ai-chat", async (req, res) => {
  try {
    const { message } = req.body;

    const prompt = `
Bạn là một trợ lý AI thân thiện.
Hãy trả lời tự nhiên bằng tiếng Việt, KHÔNG dùng JSON.

Câu hỏi:
${message}
`;

    const result = await chatModel.generateContent(prompt);
    const response = await result.response;

    res.json({
      reply: response.text()
    });
  } catch (err) {
    res.status(500).json({
      reply: "AI hiện không thể trả lời."
    });
  }
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log("Gemini Server (Model 2.0) đang chạy tại http://localhost:" + PORT);
});