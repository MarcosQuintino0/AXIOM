import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transport = nodemailer.createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: false,
  ignoreTLS: true,
});

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  await transport.sendMail({ from: 'Plataforma Aurora <nao-responda@aurora.lab>', to, subject, text });
}
