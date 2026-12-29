require('dotenv').config();
const mineflayer = require('mineflayer');
const Groq = require('groq-sdk');

const BOT_TRIGGER = 'سنيكرز';
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

const bot = mineflayer.createBot({
  host: process.env.MC_HOST || '127.0.0.1',
  port: Number(process.env.MC_PORT) || 25565,
  username: 'Snickers',
  version: process.env.MC_VERSION || undefined,
});

const isBusy = new Set();

bot.on('spawn', () => {
  console.log('✅ بوت سنيكرز دخل السيرفر وجاهز للرد في الشات.');
});

bot.on('chat', async (username, message) => {
  if (username === bot.username) return;

  const trimmed = message.trim();
  if (!trimmed.startsWith(BOT_TRIGGER)) return;

  const prompt = trimmed.slice(BOT_TRIGGER.length).trim();
  if (!prompt) {
    bot.chat(`هلا ${username}، آمرني؟`);
    return;
  }

  if (isBusy.has(username)) return;
  isBusy.add(username);

  try {
    const completion = await groq.chat.completions.create({
      model: 'openai/gpt-oss-20b',
      messages: [
        {
          role: 'system',
          content:
            'أنت بوت ذكاء اصطناعي داخل لعبة ماين كرافت اسمك "سنيكرز". مهمتك الدردشة فقط. أجب باللغة العربية بأسلوب لطيف ومختصر جداً (أقل من 200 حرف في سطر واحد) لأن شات ماين كرافت محدود الطول.',
        },
        {
          role: 'user',
          content: `${username} يقول: ${prompt}`,
        },
      ],
      max_tokens: 120,
      temperature: 0.7,
    });

    const rawReply = completion.choices[0]?.message?.content || '';
    const cleanReply = rawReply.replace(/\s+/g, ' ').trim().slice(0, 230);

    if (cleanReply) {
      bot.chat(cleanReply);
    }
  } catch (err) {
    console.error('خطأ من Groq:', err.message);
  } finally {
    isBusy.delete(username);
  }
});

bot.on('kicked', (reason) => console.log('تم طرد البوت:', reason));
bot.on('error', (err) => console.log('خطأ:', err.message));
