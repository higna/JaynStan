import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { ConfigService } from '@nestjs/config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.enableShutdownHooks();
  configureApp(app);
  const config = app.get(ConfigService);

  const port = Number(process.env.PORT || process.env.SERVER_PORT || 2500);
  const frontendUrl = config.get<string>('PUBLIC_URL') || config.get<string>('FRONTEND_URL') || `http://localhost:${process.env.CLIENT_PORT || 2000}`;
  const backendUrl = config.get<string>('BACKEND_URL') || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`;
  const paystackCallbackUrl = config.get<string>('PAYSTACK_CALLBACK_URL') || `${frontendUrl.replace(/\/$/, '')}/dashboard/invoices`;
  const paystackWebhookUrl = config.get<string>('PAYSTACK_WEBHOOK_URL') || `${backendUrl.replace(/\/$/, '')}/api/invoices/membership/paystack-webhook`;

  await app.listen(port, '0.0.0.0');

  console.log('--------------------------------------------------');
  console.log('JaynStan API server started successfully');
  console.log(`Allowed frontend origin: ${frontendUrl}`);
  console.log(`Server running on port: ${port}`);
  console.log(`Welcome page: ${backendUrl}/`);
  console.log(`API base: ${backendUrl}/api`);
  console.log(`Swagger docs: ${backendUrl}/api/docs`);
  console.log(`Health dashboard: ${backendUrl}/health`);
  console.log(`Paystack callback URL: ${paystackCallbackUrl}`);
  console.log(`Paystack webhook URL : ${paystackWebhookUrl}`);
  console.log('--------------------------------------------------');
}

bootstrap().catch((error: unknown) => {
  console.error('Failed to start the API server', error);
  process.exit(1);
});
