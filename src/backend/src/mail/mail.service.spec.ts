import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

it('sends a consultation only to the configured mailbox with the member as reply address', async () => {
  const sendMail = jest
    .fn()
    .mockResolvedValueOnce({ accepted: ['team@example.invalid'] })
    .mockResolvedValueOnce({ accepted: [] });
  (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });
  const service = new MailService(
    new ConfigService({
      SMTP_HOST: 'localhost',
      SMTP_PORT: '2525',
      CONSULTATION_EMAIL: 'team@example.invalid',
    }),
  );
  expect(
    await service.consult('company', 'user@example.invalid', 'Question'),
  ).toBe(true);
  expect(sendMail).toHaveBeenCalledWith(
    expect.objectContaining({
      to: 'team@example.invalid',
      replyTo: 'user@example.invalid',
      text: 'company\nuser@example.invalid\n\nQuestion',
    }),
  );
  expect(
    await service.consult('company', 'user@example.invalid', 'Question'),
  ).toBe(false);
});
