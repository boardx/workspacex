import { Controller, Get, Headers, Inject, NotFoundException, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import type { Response } from 'express';
import { BOARD_THUMBNAIL_SERVICE, type BoardThumbnailService } from '../../application/whiteboard/board-thumbnail';
import { assertPrincipal, type Principal } from '../../domain/principal';
import { CurrentPrincipal } from '../current-principal.decorator';

@Controller('whiteboards')
export class BoardThumbnailController {
  constructor(@Inject(BOARD_THUMBNAIL_SERVICE) private readonly service: BoardThumbnailService) {}

  @Get(':boardId/thumbnail')
  async read(
    @CurrentPrincipal() principal: Principal,
    @Param('boardId', new ParseUUIDPipe()) boardId: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    assertPrincipal(principal);
    const result = await this.service.read(principal, boardId);
    if (!result) throw new NotFoundException();
    response.vary('Authorization');
    if (result.state !== 'ready') {
      response.setHeader('Cache-Control', 'no-store');
      if (result.state === 'pending') response.setHeader('Retry-After', '3');
      response.status(result.state === 'pending' ? 202 : 204).end();
      return;
    }
    const etag = `"${result.image.etag}"`;
    response.setHeader('Cache-Control', 'private, no-cache');
    response.setHeader('ETag', etag);
    if (ifNoneMatch?.split(',').some(value => value.trim().replace(/^W\//, '') === etag || value.trim() === '*')) {
      response.status(304).end();
      return;
    }
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.type('png').send(result.image.png);
  }
}
