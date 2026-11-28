import {
  Controller,
  Post,
  Put,
  Get,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  HttpCode,
  HttpStatus,
  Req,
  Res,
  ForbiddenException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { UsersService } from './users.service';
import {
  PhotoUploadResponseDto,
  PhotoDetailResponseDto,
} from './dto/photo-response.dto';
import { UserProfileResponseDto } from './dto/user-profile-response.dto';

@ApiTags('users')
@Controller('users')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get profile, role, site, and photo metadata for current authenticated user' })
  @ApiResponse({
    status: 200,
    description: 'Current user profile details',
    type: UserProfileResponseDto,
  })
  async getMe(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UserProfileResponseDto> {
    return this.usersService.getUserProfile(user.userId);
  }

  @Post('me/photo')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('photo'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload onboarding profile photo (Version 1)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['photo'],
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description: 'Profile image (JPEG/PNG, max 5MB)',
        },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Photo v1 uploaded successfully',
    type: PhotoUploadResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid image or photo v1 already uploaded',
  })
  async uploadPhotoV1(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<PhotoUploadResponseDto> {
    return this.usersService.uploadPhotoV1(user.userId, file);
  }

  @Put('me/photo')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('photo'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Replace profile photo (Version 2)' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['photo'],
      properties: {
        photo: {
          type: 'string',
          format: 'binary',
          description: 'New profile image (JPEG/PNG, max 5MB)',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Photo v2 replaced successfully',
    type: PhotoUploadResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Photo v1 missing or invalid image',
  })
  @ApiResponse({
    status: 403,
    description: 'Photo change already used (one-time replacement rule violation)',
  })
  async replacePhotoV2(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<PhotoUploadResponseDto> {
    return this.usersService.replacePhotoV2(user.userId, file);
  }

  @Get('me/photo')
  @ApiOperation({ summary: 'Get active profile photo metadata' })
  @ApiResponse({
    status: 200,
    description: 'Active photo details',
    type: PhotoDetailResponseDto,
  })
  @ApiResponse({ status: 403, description: 'Forbidden: token user is not the owner' })
  @ApiResponse({ status: 404, description: 'No photo found' })
  async getActivePhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<PhotoDetailResponseDto> {
    const queryUid = req.query?.uid as string | undefined;
    if (queryUid && queryUid.toLowerCase() !== user.userId.toLowerCase()) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Token user is not the owner of the requested photo.',
      });
    }
    return this.usersService.getActivePhoto(user.userId);
  }

  @Get('me/photo/file')
  @ApiOperation({ summary: 'Get active profile photo file bytes' })
  @ApiResponse({ status: 200, description: 'Active photo file image bytes' })
  @ApiResponse({ status: 304, description: 'Photo not modified (ETag matches)' })
  @ApiResponse({ status: 403, description: 'Forbidden: token user is not the owner' })
  @ApiResponse({ status: 404, description: 'No active photo found' })
  async getActivePhotoFile(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const queryUid = req.query?.uid as string | undefined;
    if (queryUid && queryUid.toLowerCase() !== user.userId.toLowerCase()) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Token user is not the owner of the requested photo.',
      });
    }

    const photo = await this.usersService.getActivePhotoFile(user.userId);
    const etag = `"${photo.hash}"`;
    const clientEtag = req.headers['if-none-match'];

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (clientEtag && (clientEtag === etag || clientEtag === photo.hash)) {
      res.status(HttpStatus.NOT_MODIFIED).send();
      return;
    }

    res.setHeader('Content-Type', photo.mimeType);
    res.status(HttpStatus.OK).send(photo.data);
  }
}
