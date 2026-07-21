module.exports = {
  apps: [
    {
      name: 'charon',
      cwd: __dirname,
      script: './index.js',
      interpreter: 'node',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 5000,
      min_uptime: '10s',
      max_restarts: 10,
      max_memory_restart: '768M',
      kill_timeout: 10000,
      merge_logs: true,
      time: true,
      env_production: {
        NODE_ENV: 'production',
      },
    },
  ],
};
