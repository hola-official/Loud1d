import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './config';

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule);
  // No ValidationPipe: the controllers check their own input explicitly, so there are no
  // decorated DTO classes for it to act on and it would only add a dependency.
  app.enableCors({ origin: true });

  await app.listen(config.port);

  const log = new Logger('Loud1d');
  log.log(`listening on ${config.port}, node at ${config.rpcUrl}`);
  if (!config.databaseUrl) log.warn('no DATABASE_URL: using the in-memory store');
}

void bootstrap();
