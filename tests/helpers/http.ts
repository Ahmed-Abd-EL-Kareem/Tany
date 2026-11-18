import request, { type Agent } from 'supertest';
import { type Express } from 'express';
import { createApp } from '@/app.js';

export function createTestHttpClient(appInstance: Express = createApp()): Agent {
  return request(appInstance);
}
