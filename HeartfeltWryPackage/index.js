import mineflayer from "mineflayer";
import Groq from "groq-sdk";
import http from "http";
import "dotenv/config";

// قراءة المفتاح من إعدادات Render
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// إعدادات البوت والسيرفر (Aternos)
const SERVER = {
  host: process.env.MC_HOST || "MuXRz.aternos.me",
  port: Number(process.env.MC_PORT) || 52669,
  username: process.env.MC_USERNAME || "Snickers",
  version: process.env.MC_VERSION || "1.20.4",
  auth: "offline",
};

// الذاكرة وكلمات التنبيه
const memory = new Map();
const MAX_HISTORY = 6;
const TRIGGERS = ["سنيكرز", "سنيكر", "سنكرز", "snickers", "snicker"];

function isTriggered(msg) {
  const lower = msg.toLowerCase();
  return TRIGGERS.some((t) => lower.includes(t));
}

function pushHistory(player, role, content) {
  const hist = memory.get(player) || [];
  hist.push({ role, content });
  if (hist.length > MAX_HISTORY) hist.shift();
  memory.set(player, hist);
}

function startBot() {
  console.log("🔄 محاولة الاتصال بالسيرفر:", SERVER.host);

  const bot = mineflayer.createBot(SERVER);

  bot.once("spawn", () => {
    console.log("✅ البوت دخل السيرفر بنجاح");
    setTimeout(() => {
      if (bot.entity) bot.chat("سنيكرز جاهز 🐍");
    }, 3000);
  });

  // استقبال الشات
  bot.on("chat", async (username, message) => {
    if (username === bot.username) return;

    console.log(`📩 رسالة من ${username}: ${message}`);

    if (!isTriggered(message)) {
      console.log("↪️ تم تجاهل الرسالة (ما فيها كلمة سنيكرز)");
      return;
    }

    console.log("🎯 تم مناداة البوت! جاري توليد الرد...");
    pushHistory(username, "user", message);

    try {
      const res = await groq.chat.completions.create({
        model: "llama-3.1-8b-instant", // 👈 الموديل الجديد المتاح
        messages: [
          {
            role: "system",
            content:
              "أنت بوت اسمك سنيكرز داخل سيرفر ماينكرافت. " +
              "تتكلم بأسلوب لاعبين عرب، ردودك قصيرة جداً (سطر واحد فقط وأقل من 90 حرف)، " +
              "مرح وخفيف وذكي، وتجاوب مباشرة على السؤال بدون مقدمات.",
          },
          ...(memory.get(username) || []),
        ],
        max_tokens: 80,
        temperature: 0.8,
      });

      const reply = res.choices[0].message.content.trim();
      const short = reply.length > 110 ? reply.slice(0, 107) + "..." : reply;

      console.log(`🤖 الرد: ${short}`);
      bot.chat(short);
      pushHistory(username, "assistant", short);
    } catch (err) {
      console.error("❌ خطأ من Groq:", err.message);
    }
  });

  bot.on("error", (err) => console.error("Bot error:", err.message));
  bot.on("kicked", (reason) => {
    console.log("Kicked:", reason);
    setTimeout(startBot, 30000);
  });
  bot.on("end", () => {
    console.log("انقطع الاتصال، إعادة المحاولة بعد 30 ثانية...");
    setTimeout(startBot, 30000);
  });
}

startBot();

// Health check لـ Render
const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200);
    res.end("Snickers bot is alive 🐍");
  })
  .listen(PORT, () => console.log(`Health check on ${PORT}`));
