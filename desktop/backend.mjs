// The desktop window owns this server via a private stdin pipe.
import { startServer } from '../server.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid desktop port');
const desktopSession = process.argv[3] || '';

let app;
try {
  app = await startServer({ host: '127.0.0.1', port, explicitPort: true, desktopSession });
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? 'EADDRINUSE: ' + error.message : error.message);
  process.exit(1);
}

process.stdin.resume();
process.stdin.once('end', async () => {
  app.server.closeIdleConnections();
  const deadline = setTimeout(() => app.server.closeAllConnections(), 1500);
  deadline.unref();
  await app.close();
  clearTimeout(deadline);
});
