import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AssistantController, BRAIN, theBrain } from './assistant/assistant.controller.js';
import type { Brain } from './assistant/brain.js';
import { Auth, CODE_SENDER, type CodeSender } from './auth.js';
import { codeSender } from './mail.js';
import { CalendarController } from './calendar.controller.js';
import { ChatController } from './chat.controller.js';
import { ChoresController } from './chores.controller.js';
import { config } from './config.js';
import { Db } from './db.js';
import { FILES, fileStore, type FileStore } from './files.js';
import { FoodController } from './food.controller.js';
import { HouseholdsController } from './households.controller.js';
import { Errors, Guard } from './http.js';
import { JournalController } from './journal.controller.js';
import { MoneyController } from './money.controller.js';
import { PeopleController } from './people.controller.js';
import { PlanController } from './plan.controller.js';
import { LibraryController } from './library.controller.js';
import { OwnerController } from './owner.controller.js';
import { PlansController } from './plans.controller.js';
import { RecordsController } from './records.controller.js';
import { ScoreController } from './score.controller.js';
import './life.js';
import { openMeteo, WEATHER, type WeatherSource } from './weather.js';
import { WeatherController } from './weather.controller.js';

export const CONTROLLERS = [PeopleController, HouseholdsController, PlanController, CalendarController, ChoresController, WeatherController, FoodController, MoneyController, RecordsController, ScoreController, ChatController, JournalController, AssistantController, PlansController, LibraryController, OwnerController];
export interface Outside { sender?: CodeSender; weather?: WeatherSource; files?: FileStore; brain?: Brain | null; /** Called after each saved change. */ changed?: () => void }

@Module({})
export class AppModule {
  static with(o: Outside = {}): DynamicModule {
    return { module: AppModule, controllers: CONTROLLERS, providers: [Db, Auth, { provide: CODE_SENDER, useValue: o.sender ?? codeSender }, { provide: WEATHER, useValue: o.weather ?? openMeteo },
      { provide: BRAIN, useValue: o.brain === undefined ? theBrain() : o.brain }, { provide: FILES, useValue: o.files ?? fileStore() }, { provide: APP_GUARD, useClass: Guard }, { provide: APP_FILTER, useClass: Errors }] };
  }
}
export async function createApp(o: Outside = {}) {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.with(o), new FastifyAdapter({ bodyLimit: 1_000_000, trustProxy: true }), { logger: ['error', 'warn'] });
  app.enableCors({ origin: config.webOrigin.split(','), allowedHeaders: ['authorization', 'content-type', 'x-confirm'], methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  app.getHttpAdapter().getInstance().addContentTypeParser(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/octet-stream'], { parseAs: 'buffer', bodyLimit: 10_000_000 }, (_r: unknown, b: Buffer, done: (e: null, b: Buffer) => void) => done(null, b));
  if (o.changed) app.getHttpAdapter().getInstance().addHook('onResponse', async (req: { method: string }, reply: { statusCode: number }) => { if (req.method !== 'GET' && reply.statusCode < 400) o.changed!(); });
  app.enableShutdownHooks();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
