import {
  Controller,
  Get,
  Put,
  Query,
  Req,
  Res,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { StorageService } from './storage.service';

@ApiExcludeController()
@Controller('storage')
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Put('local')
  async uploadLocal(
    @Query('key') key: string,
    @Query('expires') expires: string,
    @Query('ct') contentType: string,
    @Query('len') contentLengthStr: string,
    @Query('sig') sig: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (this.storageService.getDriver() !== 'local') {
      throw new NotFoundException('Local storage endpoint is disabled.');
    }
    const expiresAt = Number(expires);
    const contentLength = Number(contentLengthStr);
    if (
      !key ||
      !this.storageService.verifyLocalSignature('put', key, expiresAt, sig, contentType, contentLength)
    ) {
      throw new ForbiddenException('Invalid or expired upload signature.');
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = Buffer.concat(chunks);
    if (contentLength && body.length !== contentLength) {
      throw new BadRequestException('Uploaded content length does not match signed size.');
    }

    await this.storageService.writeLocalObject(key, body, contentType || 'image/jpeg');
    res.status(200).send({ ok: true });
  }

  @Get('local')
  async downloadLocal(
    @Query('key') key: string,
    @Query('expires') expires: string,
    @Query('sig') sig: string,
    @Res() res: Response,
  ) {
    if (this.storageService.getDriver() !== 'local') {
      throw new NotFoundException('Local storage endpoint is disabled.');
    }
    const expiresAt = Number(expires);
    if (!key || !this.storageService.verifyLocalSignature('get', key, expiresAt, sig)) {
      throw new ForbiddenException('Invalid or expired download signature.');
    }

    const obj = this.storageService.readLocalObject(key);
    if (!obj) {
      throw new NotFoundException('Object not found.');
    }
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.status(200).send(obj.body);
  }
}
