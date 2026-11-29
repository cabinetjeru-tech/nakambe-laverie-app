import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { resetOwnerPasswords } from '../src/desktop';
import { JSON_DB_URL } from './global-setup';

/** « Mot de passe oublié » de l'application Windows. */
describe('Réinitialisation locale du mot de passe propriétaire', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  beforeAll(async () => {
    process.env.DATABASE_URL = JSON_DB_URL;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => { await app?.close(); });

  it('donne un code provisoire, déverrouille, ferme les sessions, impose un nouveau mot de passe', async () => {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'OWNER' } });
    await prisma.user.upsert({ where: { username: 'oublieux' }, update: {}, create: { username: 'oublieux', fullName: 'Propriétaire oublieux', roleId: role.id, passwordHash: await bcrypt.hash('Inconnu2026', 10) } });
    const old = (await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'oublieux', password: 'Inconnu2026' })).body.accessToken;
    for (let i = 0; i < 5; i++) await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'oublieux', password: 'faux' });
    const r = await resetOwnerPasswords(app);
    expect(r.usernames).toContain('oublieux');
    expect(r.password).toMatch(/^Royal[A-Z]{4}\d{4}$/);
    expect((await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${old}`)).status).toBe(401);
    const l = await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'oublieux', password: r.password });
    expect(l.status).toBe(200);
    expect(l.body.user.mustChangePassword).toBe(true);
    expect(await prisma.client.count()).toBeGreaterThanOrEqual(0);
  });
});
