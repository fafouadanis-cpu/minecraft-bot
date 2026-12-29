require('dotenv').config();
const http = require('http');
const mineflayer = require('mineflayer');
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder');
const Groq = require('groq-sdk');

// سيرفر صغير لإبقاء الخدمة شغالة على Render
const PORT = process.env.PORT || 10000;
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Snickers bot is running!');
  })
  .listen(PORT, () => {
    console.log(`Health check on ${PORT}`);
  });

const BOT_TRIGGER = 'سنيكرز';
const GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
];
const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
];

const groq = process.env.GROQ_API_KEY
  ? new Groq({ apiKey: process.env.GROQ_API_KEY })
  : null;

const SYSTEM_PROMPT = `أنت بوت ماين كرافت ذكي اسمك "سنيكرز" تتحرك وتنفذ أوامر اللاعبين بالعربية.
يجب أن ترد بصيغة JSON فقط بدون أي كلام خارجها أو علامات \`\`\`!
الأشكال المسموح بها:
{"action":"chat","reply":"رد قصير بالعربية أقل من 180 حرف"}
{"action":"come","reply":"جاي لك!"}
{"action":"follow","reply":"تمام، بلحقك!"}
{"action":"stop","reply":"وقفت!"}
{"action":"jump","count":3,"reply":"ها هو!"}
{"action":"look","reply":"أطالعك!"}
{"action":"goto","x":0,"y":64,"z":0,"reply":"رايح للإحداثيات!"}
{"action":"collect","block":"oak_log","count":3,"reply":"رايح أجمع لك!"}
{"action":"attack","target":"nearest_hostile","reply":"رايح أهاجم!"}
{"action":"drop","item":"oak_log","count":3,"reply":"رميتها لك!"}
{"action":"inventory","reply":""}
{"action":"sleep","reply":"بدور سرير أنام فيه!"}

ملاحظات:
- أسماء البلوكات بالإنجليزية مثل: oak_log, spruce_log, birch_log, stone, cobblestone, dirt, sand, coal_ore, iron_ore, diamond_ore, gold_ore, wood.
- إذا طلب ضرب وحوش عامة اجعل target="nearest_hostile"، وإذا حدد اسم موب أو لاعب اكتب اسمه بالإنجليزية (مثل zombie, skeleton, pig, cow, sheep) أو اسم اللاعب.
- إذا طلب شيء في الحقيبة بدون اسم محدد أو طلب ترحيب/سؤال فقط، استخدم action="chat" أو action="inventory".
- اجعل reply لطيفاً ومختصراً جداً (أقل من 180 حرف).`;

const isBusy = new Set();
let activeTask = null;

function cleanText(text) {
  return (text || '').replace(/\s+/g, ' ').trim().slice(0, 220);
}

function parseAction(raw) {
  if (!raw) return null;
  const cleaned = raw
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const obj = JSON.parse(match[0]);
      if (obj && typeof obj.action === 'string') return obj;
    } catch (_) {}
  }
  return { action: 'chat', reply: cleanText(cleaned) };
}

async function askGroq(contextMessage) {
  if (!groq) return null;

  for (const model of GROQ_MODELS) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: contextMessage },
        ],
        max_tokens: 200,
        temperature: 0.4,
      });

      const content = completion.choices[0]?.message?.content;
      if (content) return content;
    } catch (err) {
      if (err.status === 429 || err.status === 404) {
        console.log(`⚠️ Groq (${model}) متوقف/وصل الحد (${err.status})، جاري تجربة البديل...`);
        continue;
      }
      console.error(`❌ خطأ Groq (${model}):`, err.message);
      continue;
    }
  }
  return null;
}

async function askGemini(contextMessage) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ parts: [{ text: contextMessage }] }],
            generationConfig: {
              maxOutputTokens: 200,
              temperature: 0.4,
            },
          }),
        }
      );

      if (!res.ok) {
        console.log(`⚠️ Gemini (${model}) خطأ ${res.status}، جاري تجربة البديل...`);
        continue;
      }

      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return text;
    } catch (err) {
      console.error(`❌ خطأ Gemini (${model}):`, err.message);
      continue;
    }
  }
  return null;
}

async function askAI(contextMessage) {
  const groqRaw = await askGroq(contextMessage);
  if (groqRaw) return parseAction(groqRaw);

  console.log('🔁 تم التحويل إلى Gemini API...');
  const geminiRaw = await askGemini(contextMessage);
  if (geminiRaw) return parseAction(geminiRaw);

  return { action: 'chat', reply: 'خلصت طاقتي اليوم يا صاحبي، كلمني بكرة!' };
}

function stopCurrentTask(bot) {
  if (activeTask) {
    activeTask.cancelled = true;
    activeTask = null;
  }
  try {
    bot.pathfinder.setGoal(null);
    bot.clearControlStates();
    bot.stopDigging();
  } catch (_) {}
}

async function executeAction(bot, username, cmd) {
  const player = bot.players[username]?.entity;
  const reply = cleanText(cmd.reply);

  switch (cmd.action) {
    case 'chat': {
      if (reply) bot.chat(reply);
      return;
    }

    case 'stop': {
      stopCurrentTask(bot);
      bot.chat(reply || 'وقفت تماماً!');
      return;
    }

    case 'look': {
      if (!player) {
        bot.chat('مو شايفك قريب مني!');
        return;
      }
      await bot.lookAt(player.position.offset(0, player.height, 0));
      if (reply) bot.chat(reply);
      return;
    }

    case 'jump': {
      const count = Math.min(Math.max(Number(cmd.count) || 1, 1), 10);
      if (reply) bot.chat(reply);
      for (let i = 0; i < count; i++) {
        bot.setControlState('jump', true);
        await new Promise((r) => setTimeout(r, 250));
        bot.setControlState('jump', false);
        await new Promise((r) => setTimeout(r, 350));
      }
      return;
    }

    case 'come': {
      if (!player) {
        bot.chat('مو شايف مكانك، قرب مني شوي!');
        return;
      }
      stopCurrentTask(bot);
      const { x, y, z } = player.position;
      bot.pathfinder.setGoal(new goals.GoalNear(x, y, z, 2));
      bot.chat(reply || 'جاي لك!');
      return;
    }

    case 'follow': {
      if (!player) {
        bot.chat('مو شايفك، قرب مني شوي حتى ألحقك!');
        return;
      }
      stopCurrentTask(bot);
      bot.pathfinder.setGoal(new goals.GoalFollow(player, 2), true);
      bot.chat(reply || 'تمام، بلحقك!');
      return;
    }

    case 'goto': {
      const x = Number(cmd.x);
      const y = Number(cmd.y);
      const z = Number(cmd.z);
      if ([x, y, z].some(Number.isNaN)) {
        bot.chat('عطني إحداثيات صحيحة (x y z)!');
        return;
      }
      stopCurrentTask(bot);
      bot.pathfinder.setGoal(new goals.GoalNear(x, y, z, 2));
      bot.chat(reply || `رايح إلى ${x} ${y} ${z}`);
      return;
    }

    case 'inventory': {
      const items = bot.inventory.items();
      if (!items.length) {
        bot.chat('حقيبتي فاضية حالياً!');
        return;
      }
      const summary = items
        .map((it) => `${it.name} x${it.count}`)
        .join(', ')
        .slice(0, 210);
      bot.chat(`معي: ${summary}`);
      return;
    }

    case 'drop': {
      const itemName = (cmd.item || '').toLowerCase();
      const items = bot.inventory.items();
      if (!items.length) {
        bot.chat('ما معي أي شي أرميه!');
        return;
      }
      const target =
        items.find((it) => it.name === itemName) ||
        items.find((it) => itemName && it.name.includes(itemName)) ||
        items[0];
      const count = Math.min(Number(cmd.count) || target.count, target.count);
      if (player) await bot.lookAt(player.position.offset(0, player.height, 0));
      await bot.toss(target.type, null, count);
      bot.chat(reply || `رميت لك ${target.name} x${count}`);
      return;
    }

    case 'collect': {
      const blockName = (cmd.block || 'oak_log').toLowerCase();
      const count = Math.min(Math.max(Number(cmd.count) || 1, 1), 16);
      stopCurrentTask(bot);
      const task = { cancelled: false };
      activeTask = task;

      bot.chat(reply || `رايح أجمع ${count} من ${blockName}`);

      let collected = 0;
      for (let i = 0; i < count; i++) {
        if (task.cancelled) break;
        const block = bot.findBlock({
          matching: (b) => b && (b.name === blockName || b.name.includes(blockName)),
          maxDistance: 40,
        });
        if (!block) {
          bot.chat(`ما لقيت ${blockName} قريب مني (جمعت ${collected}).`);
          break;
        }
        try {
          await bot.pathfinder.goto(new goals.GoalLookAtBlock(block.position, bot.world));
          if (task.cancelled) break;
          await bot.dig(block);
          collected++;
        } catch (err) {
          console.log('⚠️ خطأ أثناء التجميع:', err.message);
          break;
        }
      }
      if (!task.cancelled && collected > 0) {
        bot.chat(`خلصت! جمعت ${collected} من ${blockName}.`);
      }
      if (activeTask === task) activeTask = null;
      return;
    }

    case 'attack': {
      const targetName = (cmd.target || 'nearest_hostile').toLowerCase();
      const hostileNames = new Set([
        'zombie',
        'skeleton',
        'creeper',
        'spider',
        'enderman',
        'witch',
        'drowned',
        'husk',
        'stray',
        'pillager',
        'vindicator',
        'phantom',
        'slime',
      ]);

      const entity = bot.nearestEntity((e) => {
        if (!e || e === bot.entity) return false;
        const dist = e.position.distanceTo(bot.entity.position);
        if (dist > 32) return false;
        if (targetName === 'nearest_hostile') {
          return hostileNames.has((e.name || '').toLowerCase());
        }
        const n = (e.name || e.username || '').toLowerCase();
        return n === targetName || n.includes(targetName);
      });

      if (!entity) {
        bot.chat('ما لقيت هدف قريب مني!');
        return;
      }

      stopCurrentTask(bot);
      const task = { cancelled: false };
      activeTask = task;
      bot.chat(reply || `رايح أضرب ${entity.name || entity.username}!`);

      // تجهيز سيف إذا موجود
      const sword = bot.inventory.items().find((it) => it.name.includes('sword'));
      if (sword) {
        try {
          await bot.equip(sword, 'hand');
        } catch (_) {}
      }

      for (let i = 0; i < 15; i++) {
        if (task.cancelled || !entity.isValid) break;
        const dist = entity.position.distanceTo(bot.entity.position);
        if (dist > 3.2) {
          bot.pathfinder.setGoal(new goals.GoalFollow(entity, 2), true);
        } else {
          bot.pathfinder.setGoal(null);
          await bot.lookAt(entity.position.offset(0, entity.height * 0.8, 0));
          bot.attack(entity);
        }
        await new Promise((r) => setTimeout(r, 600));
      }
      bot.pathfinder.setGoal(null);
      if (activeTask === task) activeTask = null;
      return;
    }

    case 'sleep': {
      const bed = bot.findBlock({
        matching: (b) => b && b.name.includes('bed'),
        maxDistance: 20,
      });
      if (!bed) {
        bot.chat('ما لقيت سرير قريب مني!');
        return;
      }
      stopCurrentTask(bot);
      try {
        await bot.pathfinder.goto(new goals.GoalNear(bed.position.x, bed.position.y, bed.position.z, 2));
        await bot.sleep(bed);
        bot.chat(reply || 'تصبح على خير!');
      } catch (err) {
        bot.chat('ما قدرت أنام الحين (يمكن مو ليل أو في وحوش قريبة).');
      }
      return;
    }

    default: {
      if (reply) bot.chat(reply);
    }
  }
}

function createBot() {
  const host = process.env.MC_HOST || 'MuXRz.aternos.me';
  const port = Number(process.env.MC_PORT) || 25565;

  console.log(`🔄 محاولة الاتصال بالسيرفر: ${host}`);

  const bot = mineflayer.createBot({
    host,
    port,
    username: process.env.MC_USERNAME || 'Snickers',
    version: process.env.MC_VERSION || undefined,
  });

  bot.loadPlugin(pathfinder);

  bot.on('spawn', () => {
    const mcData = require('minecraft-data')(bot.version);
    const defaultMove = new Movements(bot, mcData);
    bot.pathfinder.setMovements(defaultMove);
    console.log('✅ البوت دخل السيرفر بنجاح (مع نظام الحركة والأوامر)');
  });

  bot.on('chat', async (username, message) => {
    if (username === bot.username) return;

    const trimmed = message.trim();
    if (!trimmed.startsWith(BOT_TRIGGER)) return;

    console.log(`💬 ${username}: ${trimmed}`);

    const prompt = trimmed.slice(BOT_TRIGGER.length).trim();
    if (!prompt) {
      bot.chat(`هلا ${username}، آمرني؟`);
      return;
    }

    if (isBusy.has(username)) return;
    isBusy.add(username);

    try {
      const botPos = bot.entity.position;
      const pEntity = bot.players[username]?.entity;
      const pPos = pEntity
        ? `${Math.round(pEntity.position.x)}, ${Math.round(pEntity.position.y)}, ${Math.round(pEntity.position.z)}`
        : 'غير معروف';
      const inv = bot.inventory
        .items()
        .map((i) => `${i.name}:${i.count}`)
        .join(', ');

      const contextMessage = [
        `اللاعب: ${username}`,
        `موقع اللاعب: (${pPos})`,
        `موقعي: (${Math.round(botPos.x)}, ${Math.round(botPos.y)}, ${Math.round(botPos.z)})`,
        `صحتي: ${bot.health}/20 | الجوع: ${bot.food}/20`,
        `حقيبتي: ${inv || 'فاضية'}`,
        `الطلب: ${prompt}`,
      ].join('\n');

      const cmd = await askAI(contextMessage);
      console.log('🤖 أمر AI:', cmd);
      await executeAction(bot, username, cmd);
    } catch (err) {
      console.error('❌ خطأ عام:', err.message);
      bot.chat('صار خطأ وأنا أنفذ الطلب!');
    } finally {
      isBusy.delete(username);
    }
  });

  bot.on('kicked', (reason) => console.log('⚠️ تم طرد البوت:', reason));
  bot.on('error', (err) => console.log('❌ خطأ:', err.message));
  bot.on('end', () => {
    stopCurrentTask(bot);
    console.log('🔌 انقطع الاتصال، إعادة المحاولة بعد 10 ثواني...');
    setTimeout(createBot, 10000);
  });
}

createBot();
