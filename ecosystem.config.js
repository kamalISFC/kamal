module.exports = {
  apps: [
    {
      name: 'backend-prod',
      script: 'app.js',
      exec_mode: 'cluster',
      instances: 2,
    //   max_memory_restart: '50M',
      autorestart: true,
    },
  ],
};