import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '../../db/prisma.js'
import {
  app,
  createPatient,
  createUser,
  loginAs,
  loginToken,
  resetDatabase,
  TEST_PASSWORD,
} from '../../test/helpers.js'

const newPatient = {
  email: 'luz@test.com',
  password: '12345678',
  firstName: 'Luz',
  lastName: 'Méndez',
  birthDate: '1990-05-21',
  phone: '(55) 1234-5678',
}

describe('auth (integration)', () => {
  beforeEach(async () => {
    await resetDatabase()
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('registers a patient: user account and profile in one request', async () => {
    const response = await request(app).post('/auth/register').send(newPatient).expect(201)

    expect(response.body.patient).toMatchObject({
      email: 'luz@test.com',
      phone: '+525512345678',
      hasAccount: true,
    })
    expect(await prisma.user.count({ where: { role: 'patient' } })).toBe(1)
    expect(await prisma.patient.count()).toBe(1)
  })

  it('rejects a second registration with the same email (409)', async () => {
    await request(app).post('/auth/register').send(newPatient).expect(201)
    await request(app).post('/auth/register').send(newPatient).expect(409)
  })

  it('never stores or returns the password', async () => {
    const response = await request(app).post('/auth/register').send(newPatient).expect(201)
    const user = await prisma.user.findUniqueOrThrow({ where: { email: newPatient.email } })

    expect(JSON.stringify(response.body)).not.toContain('password')
    expect(user.passwordHash).not.toBe(newPatient.password)
    expect(user.passwordHash).toMatch(/^\$2b\$/)
  })

  it('logs in with an httpOnly, SameSite=Strict cookie', async () => {
    const patient = await createPatient()

    const response = await request(app)
      .post('/auth/login')
      .send({ email: patient.user?.email, password: TEST_PASSWORD })
      .expect(200)

    const cookie = String(response.headers['set-cookie'])
    expect(cookie).toContain('access_token=')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Strict')
  })

  it('rejects a wrong password (401)', async () => {
    const patient = await createPatient()

    await request(app)
      .post('/auth/login')
      .send({ email: patient.user?.email, password: 'wrong-password' })
      .expect(401)
  })

  it('keeps the session until logout', async () => {
    const patient = await createPatient()
    const agent = await loginAs(patient.user?.email ?? '')

    await agent.get('/auth/me').expect(200)
    await agent.post('/auth/logout').expect(204)
    await agent.get('/auth/me').expect(401)
  })

  it('rejects an email that is not registered with the same message (401)', async () => {
    const response = await request(app)
      .post('/auth/login')
      .send({ email: 'nadie@test.com', password: 'whatever-password' })
      .expect(401)

    expect(response.body).toEqual({ error: 'Invalid email or password' })
  })

  describe('mobile app (Bearer token)', () => {
    it('gives the token in the body, without a cookie and not to be cached', async () => {
      const patient = await createPatient()

      const response = await request(app)
        .post('/auth/token')
        .send({ email: patient.user?.email, password: TEST_PASSWORD })
        .expect(200)

      expect(response.body).toMatchObject({
        user: { id: patient.user?.id, role: 'patient' },
        token: expect.any(String),
      })
      const expiresIn = new Date(response.body.expiresAt).getTime() - Date.now()
      expect(expiresIn).toBeGreaterThan(59 * 60 * 1000)
      expect(expiresIn).toBeLessThanOrEqual(60 * 60 * 1000)
      expect(response.headers['set-cookie']).toBeUndefined()
      expect(response.headers['cache-control']).toBe('no-store')
      expect(JSON.stringify(response.body)).not.toContain('password')
    })

    it('rejects a wrong password with the same message as /auth/login (401)', async () => {
      const patient = await createPatient()

      const response = await request(app)
        .post('/auth/token')
        .send({ email: patient.user?.email, password: 'wrong-password' })
        .expect(401)

      expect(response.body).toEqual({ error: 'Invalid email or password' })
    })

    it('accepts the token as "Authorization: Bearer"', async () => {
      const patient = await createPatient()
      const token = await loginToken(patient.user?.email ?? '')

      const response = await request(app)
        .get('/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200)

      expect(response.body.user).toMatchObject({ id: patient.user?.id })
    })

    it('rejects a malformed or forged header (401)', async () => {
      await request(app).get('/auth/me').set('Authorization', 'Bearer').expect(401)
      await request(app).get('/auth/me').set('Authorization', 'Bearer not-a-jwt').expect(401)
    })

    it('never treats a bad header as a visitor on public routes (401)', async () => {
      await request(app).get('/services').expect(200)
      await request(app).get('/services').set('Authorization', 'Bearer not-a-jwt').expect(401)
    })

    it('uses the header when a request also has a cookie', async () => {
      const patient = await createPatient()
      const agent = await loginAs(patient.user?.email ?? '')
      const employee = await createUser('employee')
      const token = await loginToken(employee.email)

      const response = await agent.get('/auth/me').set('Authorization', `Bearer ${token}`)

      expect(response.body.user).toMatchObject({ id: employee.id, role: 'employee' })
    })

    it('rejects a disabled account even with a valid token (401)', async () => {
      const employee = await createUser('employee')
      const token = await loginToken(employee.email)
      await prisma.user.update({ where: { id: employee.id }, data: { active: false } })

      await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`).expect(401)
    })
  })
})
