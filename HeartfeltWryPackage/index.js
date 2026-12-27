const express = require('express');
const mineflayer = require('mineflayer');

// ===== سيرفر الويب (مفيد إذا اخترت Web Service بدل Worker) =====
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
  host: 'MuXRz.aternos.me',
  port: 52669,
  username: 'Kit_Kato',    // بدون مسافات أفضل
  version: '26.4.1',         // تأكد أنها نفس نسخة سيرفر Aternos
  auth: 'offline'
};

let bot;

function createBot() {
  console.log('Connecting Kit Kato...');

  bot = mineflayer.createBot(botConfig);

  bot.once('spawn', () => {
    console.log('Kit Kato joined the server! 🐱');
    startRandomWalk();
  });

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

function startRandomWalk() {
  setInterval(() => {
    if (!bot || !bot.entity) return;

    const yaw = Math.random() * Math.PI * 2;
    bot.look(yaw, 0, true);
    bot.setControlState('forward', true);

    const walkTime = 1000 + Math.random() * 2000;

    setTimeout(() => {
      if (bot) {
        bot.setControlState('forward', false);
        bot.setControlState('back', false);
        bot.setControlState('left', false);
        bot.setControlState('right', false);
      }
    }, walkTime);

    if (Math.random() < 0.3) {
      bot.setControlState('jump', true);
      setTimeout(() => { if (bot) bot.setControlState('jump', false); }, 300);
    }

    const sideMove = Math.random();
    if (sideMove < 0.25) {
      bot.setControlState('left', true);
      setTimeout(() => { if (bot) bot.setControlState('left', false); }, walkTime / 2);
    } else if (sideMove < 0.5) {
      bot.setControlState('right', true);
      setTimeout(() => { if (bot) bot.setControlState('right', false); }, walkTime / 2);
    }
  }, 3000);
}

createBot();
