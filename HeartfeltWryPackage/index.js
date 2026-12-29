import mineflayer from "mineflayer";
import Groq from "groq-sdk";
import http from "http";
import "dotenv/config";

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

const SERVER = {
  host: process.env.MC_HOST || "MuXRz.aternos.me",
  port: Number(process.env.MC_PORT) || 52669,
  username: process.env.MC_USERNAME || "Snickers",
  version: process.env.MC_VERSION || "1.20.4",
  auth: "offline",
};

const memory = new Map();
const MAX_HISTORY = 6;
const TRIGGERS = ["سنيكرز", "سنيكر", "سنكرز", "snickers", "snicker"];

// متغيرات التحكم
let currentTarget = null; // اللاعب اللي نتبعه
let attackTarget = null;  // اللاعب اللي نهاجمه
let wanderInterval = null;
let currentBot = null;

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

// دالة المشي العشوائي
function startWandering(bot) {
  if (wanderInterval) clearInterval(wanderInterval);
  wanderInterval = setInterval(() => {
    if (!bot.entity || attackTarget || currentTarget) return;

    const actions = ["forward", "back", "left", "right"];
    const action = actions[Math.floor(Math.random() * actions.length)];
    const duration = 1000 + Math.random() * 1500;

    bot.setControlState(action, true);
    setTimeout(() => {
      bot.setControlState(action, false);
      bot.look(Math.random() * Math.PI * 2, 0);
    }, duration);
  }, 5000); // يتحرك كل 5 ثواني
}

// دالة الأكل لما يجوع
async function autoEat(bot) {
  setInterval(async () => {
    if (bot.food !== undefined && bot.food < 14) {
      const foodItem = bot.inventory.items().find((item) =>
        item.name.includes("bread") ||
        item.name.includes("cooked") ||
        item.name.includes("apple") ||
        item.name.includes("carrot") ||
        item.name.includes("potato")
      );
      if (foodItem) {
        try {
          await bot.equip(foodItem, "hand");
          await bot.consume();
          console.log("🍽️ البوت أكل لأنه جاع");
        } catch (err) {
          console.log("⚠️ ما قدر يأكل:", err.message);
        }
      }
    }
  }, 10000);
}

// استخراج اسم اللاعب المطلوب من الجملة
function extractTargetName(message) {
  const words = message.split(" ");
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (
      w !== "هاجم" &&
      w !== "اقتل" &&
      w !== "اضرب" &&
      w !== "سنيكرز" &&
      w !== "snickers"
    ) {
      return w.replace(/[^\w\u0600-\u06FF]/g, ""); // تنظيف
    }
  }
  return null;
}

function startBot() {
  console.log("🔄 محاولة الاتصال بالسيرفر:", SERVER.host);
  const bot = mineflayer.createBot(SERVER);
  currentBot = bot;

  bot.once("spawn", () => {
    console.log("✅ البوت دخل السيرفر بنجاح");
    startWandering(bot);
    autoEat(bot);
    setTimeout(() => {
      if (bot.entity) bot.chat("سنيكرز جاهز 🐍");
    }, 3000);
  });

  bot.on("chat", async (username, message) => {
    if (username === bot.username) return;
    if (!isTriggered(message)) return;

    console.log(`📩 ${username}: ${message}`);
    const lowerMsg = message.toLowerCase();

    // 1. أمر "تعال" أو "يجي عندي"
    if (
      lowerMsg.includes("تعال") ||
      lowerMsg.includes("يجي عندي") ||
      lowerMsg.includes("come")
    ) {
      const player = bot.players[username];
      if (player && player.entity) {
        currentTarget = username;
        attackTarget = null;
        bot.chat(`جاي لعندك يا ${username} 🏃‍♂️`);
        const followInterval = setInterval(() => {
          if (currentTarget !== username || !bot.players[username]?.entity) {
            clearInterval(followInterval);
            return;
          }
          bot.pathfinder?.setGoal?.(null); // لو pathfinder متوفر
          const targetPos = bot.players[username].entity.position;
          bot.lookAt(targetPos.offset(0, 1.6, 0));
          bot.setControlState("forward", true);
        }, 500);
      } else {
        bot.chat("ما أشوفك باللعبة 🤔");
      }
      return;
    }

    // 2. أمر الهجوم
    if (
      lowerMsg.includes("هاجم") ||
      lowerMsg.includes("اضرب") ||
      lowerMsg.includes("اقتل")
    ) {
      const targetName = extractTargetName(message);
      if (targetName && bot.players[targetName]) {
        attackTarget = targetName;
        currentTarget = null;
        bot.chat(`يلا نهاجم ${targetName} ⚔️`);
        const attackInterval = setInterval(() => {
          const targetPlayer = bot.players[attackTarget];
          if (!targetPlayer || !targetPlayer.entity) {
            clearInterval(attackInterval);
            attackTarget = null;
            return;
          }
          const pos = targetPlayer.entity.position;
          bot.lookAt(pos.offset(0, 1.6, 0));
          bot.setControlState("forward", true);
          bot.setControlState("sprint", true);
          if (bot.entity.position.distanceTo(pos) < 3) {
            bot.attack(targetPlayer.entity);
          }
        }, 400);
      } else {
        bot.chat("ما لقيت اللاعب اللي تبي أهاجمه 😅");
      }
      return;
    }

    // 3. إذا ما فيه أمر خاص، يجاوب بالذكاء الاصطناعي
    pushHistory(username, "user", message);
    try {
      const res = await groq.chat.completions.create({
        model: "llama-3.1-8b-instant",
        messages: [
          {
            role: "system",
            content:
              "أنت بوت اسمك سنيكرز داخل سيرفر ماينكرافت. " +
              "تتكلم بأسلوب لاعبين عرب، ردودك قصيرة جداً (سطر واحد وأقل من 90 حرف)، " +
              "مرح وخفيف وذكي، تجاوب مباشرة بدون مقدمات.",
          },
          ...(memory.get(username) || []),
        ],
        max_tokens: 80,
        temperature: 0.8,
      });

      const reply = res.choices[0].message.content.trim();
      const short = reply.length > 110 ? reply.slice(0, 107) + "..." : reply;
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

const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200);
    res.end("Snickers bot is alive 🐍");
  })
  .listen(PORT, () => console.log(`Health check on ${PORT}`));
