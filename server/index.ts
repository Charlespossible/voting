import { createApp } from './app';
import { config } from './config';

createApp().listen(config.port, (err?: Error & { code?: string }) => {
  if (err) {
    console.error(err.code === 'EADDRINUSE'
      ? `Port ${config.port} is already used by another program. Change PORT in .env, then start again.`
      : err.message);
    process.exit(1);
  }
  console.log(`Voting system running on port ${config.port}`);
});
