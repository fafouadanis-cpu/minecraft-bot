const express = require('express');
const mineflayer = require('mineflayer');

// ===== سيرفر الويب لمنع Replit من الإيقاف =====
const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => {
  res.send('Kit Kato is alive! 🐱');
});

app.listen(PORT, () => {
  console.log(`Heartbeat server running on port ${PORT}`);
});

// ===== إعدادات البوت =====
const botConfig = {
  host: '7gr1.aternos.me',
  port: 20214,
  username: 'Kit Kato',
  version: '1.20.1',       // غيّرها حسب نسخة سيرفرك
  auth: 'offline'
};

let bot;

function createBot() {
  console.log('Connecting Kit Kato...');

  bot = mineflayer.createBot(botConfig);

  // عند الدخول بنجاح
  bot.once('spawn', () => {
    console.log('Kit Kato joined the server! 🐱');
    startRandomWalk();
  });

  // إعادة الاتصال عند الانقطاع
  bot.on('end', (reason) => {
    console.log('Disconnected:', reason, '- Reconnecting in 10s...');
    setTimeout(createBot, 10000);
  });

  bot.on('error', (err) => {
    console.log('Error:', err.message);
  });

  bot.on('kicked', (reason) => {
    console.log('Kicked:', reason);
  });
}

// ===== المشي في اتجاهات عشوائية =====
function startRandomWalk() {
  setInterval(() => {
    if (!bot || !bot.entity) return;

    // اتجاه عشوائي بين 0 و 360 درجة
    const yaw = Math.random() * Math.PI * 2;

    // ضبط اتجاه النظر (وهو ما يحدد اتجاه المشي)
    bot.look(yaw, 0, true);

    // المشي للأمام لمدة عشوائية بين 1 و 3 ثواني
    bot.setControlState('forward', true);

    const walkTime = 1000 + Math.random() * 2000;

    setTimeout(() => {
      if (bot) {
        bot.setControlState('forward', false);
        // قف مكانك قليلاً قبل الاتجاه الجديد
        bot.setControlState('back', false);
        bot.setControlState('left', false);
        bot.setControlState('right', false);
      }
    }, walkTime);

    // أحياناً اقفز لتجنب العوائق الصغيرة
    if (Math.random() < 0.3) {
      bot.setControlState('jump', true);
      setTimeout(() => {
        if (bot) bot.setControlState('jump', false);
      }, 300);
    }

    // أحياناً امشِ جانبياً
    const sideMove = Math.random();
    if (sideMove < 0.25) {
      bot.setControlState('left', true);
      setTimeout(() => { if (bot) bot.setControlState('left', false); }, walkTime / 2);
    } else if (sideMove < 0.5) {
      bot.setControlState('right', true);
      setTimeout(() => { if (bot) bot.setControlState('right', false); }, walkTime / 2);
    }

  }, 3000); // كل 3 ثواني يختار اتجاه جديد
}

// ابدأ البوت
createBot();
{
  "name": "kit-kat",
  "version": "26.2",
  "main": "index.js",
  "scripts": {
    "start": "node index.js"
  },
  "dependencies": {
    "mineflayer": "^4.20.0",
    "express": "^4.19.2"
  }
}