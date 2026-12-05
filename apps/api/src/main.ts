import { createApi } from './app';
import { apiRuntime } from '../../../packages/runtime/src/config';

createApi()
  .then(async (app) => {
    const { host, port } = apiRuntime();
    await app.listen(port, host);
    console.log('Private Nest API ready; browser access requires BFF.');
  })
  .catch(() => {
    console.error(
      'API startup failed; check required local configuration and database availability.',
    );
    process.exitCode = 1;
  });
