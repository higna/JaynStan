import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type RedisClientType } from 'redis';
import { DatabaseService } from './database/database.service.js';

@Injectable()
export class AppService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AppService.name);
  private readonly redis: RedisClientType;

  constructor(private readonly config: ConfigService, private readonly database: DatabaseService) {
    this.redis = createClient({ url: this.config.get<string>('REDIS_URL') });
    this.redis.on('error', (error) => this.logger.error(`Redis connection error: ${error.message}`));
  }

  async onModuleInit() {
    try {
      await this.redis.connect();
    } catch (error) {
      this.logger.warn(`Redis is unavailable: ${error instanceof Error ? error.message : error}`);
    }
  }

  async onModuleDestroy() {
    if (this.redis.isOpen) await this.redis.quit();
  }

  async getDependencyStatus() {
    const dependencies: Record<string, 'connected' | 'unavailable'> = {
      postgres: 'unavailable',
      redis: 'unavailable',
    };

    try {
      await this.database.query('SELECT 1');
      dependencies.postgres = 'connected';
    } catch {}

    try {
      await this.redis.ping();
      dependencies.redis = 'connected';
    } catch {}

    return dependencies;
  }

  async getRedisValue(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  async setRedisValue(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds) await this.redis.set(key, value, { EX: ttlSeconds });
    else await this.redis.set(key, value);
  }

  async consumeRedisValue(key: string): Promise<string | null> {
    return this.redis.getDel(key);
  }

  getWelcomeHtml(): string {
    const frontendUrl = this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:2000';
    const environment = this.config.get<string>('NODE_ENV') ?? 'development';

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="JaynStan creative services platform API">
  <link rel="icon" type="image/png" href="/JS.png">
  <title>JaynStan API</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, sans-serif; background: #11120f; color: #f7f4e9; }
    * { box-sizing: border-box; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; padding: 24px; background: radial-gradient(ellipse at 15% 12%, #57491955 0, transparent 42%), radial-gradient(ellipse at 90% 85%, #252b1c 0, transparent 38%), #10110e; }
    main { width: min(760px, 100%); padding: clamp(28px, 7vw, 60px); border: 1px solid #ffffff20; border-radius: 28px; background: linear-gradient(145deg,#1c1d17f5,#141510f5); box-shadow: 0 28px 100px #0009; }
    .brand { display:flex; align-items:center; gap:12px; margin-bottom:36px; }
    .brand img { width:40px; height:40px; border:1px solid #e8c54755; border-radius:12px; }
    .brand span { color:#f3e9bf; font-size:.72rem; font-weight:800; letter-spacing:.16em; }
    .eyebrow { color: #e8c547; font-size: .7rem; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
    h1 { margin: 12px 0; font-size: clamp(2.5rem, 8vw, 4.5rem); letter-spacing: -.065em; line-height:1; }
    p { color: #c8c6ba; line-height: 1.7; }
    .meta { display: grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap: 12px; margin: 30px 0; }
    .meta div { padding:16px; border:1px solid #ffffff15; border-radius:14px; background:#ffffff06; }
    .meta span { display: block; color: #99988e; font-size: .7rem; text-transform:uppercase; letter-spacing:.1em; }
    .meta strong { display: block; margin-top: 7px; font-size:.9rem; }
    nav { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 30px; }
    a { display: inline-block; padding: 12px 16px; border: 1px solid #ffffff2b; border-radius: 999px; color: #f7f4e9; text-decoration: none; transition:background .2s,border .2s; }
    a:hover { background:#ffffff12; border-color:#ffffff55; }
    a.primary { border-color: #e8c547; background: #e8c547; color: #171813; font-weight: 700; }
    @media(max-width:480px){.meta{grid-template-columns:1fr}.brand{margin-bottom:28px}}
  </style>
</head>
<body>
  <main>
    <div class="brand"><img src="/JS.png" alt="JaynStan"><span>JAYNSTAN</span></div>
    <div class="eyebrow">Backend API &middot; ${environment}</div>
    <h1>Platform services</h1>
    <p>Welcome to the JaynStan backend. Explore API operations, review live service health, or return to the client workspace.</p>
    <div class="meta"><div><span>API base</span><strong>/api</strong></div><div><span>Environment</span><strong>${environment}</strong></div></div>
    <nav><a class="primary" href="/api/docs">API documentation</a><a href="/health">Service health</a><a href="${frontendUrl}" target="_blank" rel="noreferrer">Open client</a></nav>
  </main>
</body>
</html>`;
  }
}
