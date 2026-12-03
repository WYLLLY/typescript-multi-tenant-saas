import { createApi } from './app';

createApi()
  .then(async (app) => {
    await app.listen(Number(process.env.PORT ?? 4100), '127.0.0.1');
    console.log('Private local Nest API ready on loopback; browser access requires BFF.');
  })
  .catch(() => {
    console.error(
      'API startup failed; check required local configuration and database availability.',
    );
    process.exitCode = 1;
  });
