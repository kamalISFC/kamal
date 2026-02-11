// memory-watchdog.js
const pm2 = require('pm2');

const APP_NAME = 'backend-prod';
const MEMORY_LIMIT_MB = 500;

pm2.connect(err => {
  if (err) {
    console.error('PM2 connection error:', err);
    process.exit(2);
  }

  pm2.list((err, processes) => {
    if (err) {
      console.error('Failed to list PM2 apps:', err);
      return pm2.disconnect();
    }

    // Filter for your app only
    const appProcs = processes.filter(p => p.name === APP_NAME);

    const totalMemory = appProcs.reduce((sum, proc) => sum + proc.monit.memory, 0); // in bytes
    const totalMemoryMB = totalMemory / (1024 * 1024);

    console.log(`[WATCHDOG] Total memory used by "${APP_NAME}": ${totalMemoryMB.toFixed(2)} MB`);

    if (totalMemoryMB > MEMORY_LIMIT_MB) {
      console.warn(`exceeded: ${totalMemoryMB.toFixed(2)} MB > ${MEMORY_LIMIT_MB} MB`);
      pm2.restart(APP_NAME, err => {
        if (err) console.error('Restart failed:', err);
        else console.log(`[WATCHDOG] ✅ Restarted ${APP_NAME}`);
        pm2.disconnect();
      });
    } else {
      pm2.disconnect();
    }
  });
});