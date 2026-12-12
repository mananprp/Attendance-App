import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as express from 'express';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { BootstrapSeedService } from './database/bootstrap-seed.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.enableCors();
  app.setGlobalPrefix('v1');
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Serve uploaded files statically
  const uploadsDir = process.env.UPLOAD_DIR || 'uploads';
  const uploadsPath = path.resolve(process.cwd(), uploadsDir);
  app.use('/uploads', express.static(uploadsPath));
  app.use('/v1/uploads', express.static(uploadsPath));

  // Serve admin web portal statically
  const adminDistPath = path.resolve(process.cwd(), 'admin-ui', 'dist');
  app.use('/admin', express.static(adminDistPath));
  app.use('/assets', express.static(path.join(adminDistPath, 'assets')));
  app.use('/admin/*', (req: express.Request, res: express.Response) => {
    res.sendFile(path.join(adminDistPath, 'index.html'));
  });

  const config = new DocumentBuilder()
    .setTitle('Attendance App Backend API')
    .setDescription('Face-verified geofenced attendance system API')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  // Safe startup: only seeds when AUTO_SEED=true and NODE_ENV!==production, and warns if no SUPER_ADMIN exists
  await BootstrapSeedService.runStartup(app.get(DataSource), process.env);

  const port = process.env.PORT || 3000;
  await app.listen(port, '0.0.0.0');
  console.log(`Attendance Backend server running on http://0.0.0.0:${port}`);
  console.log(`Swagger API Docs available at http://localhost:${port}/docs`);
}
bootstrap();
