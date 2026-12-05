import { createServer } from 'node:http';
import nodemailer from 'nodemailer';
import { bookingEmail } from '../../supabase/functions/_shared/booking-smtp.js';

const port = Number(process.env.BOOKING_SMTP_PORT || 5177);
const server = createServer(async (request, response) => {
  if (request.url !== '/api/booking-email') {
    response.writeHead(404).end();
    return;
  }
  let body;
  if (request.method === 'POST') {
    body = '';
    try {
      for await (const chunk of request) {
        body += chunk;
        if (Buffer.byteLength(body) > 32768) {
          response.writeHead(413).end();
          return;
        }
      }
    } catch {
      response.writeHead(400).end();
      return;
    }
  }
  const result = await bookingEmail(new Request('http://localhost/api/booking-email', {
    method: request.method, headers: request.headers, body,
  }), process.env, nodemailer.createTransport);
  response.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text());
});

server.listen(port, '127.0.0.1', () => console.log(`Booking SMTP server is listening on 127.0.0.1:${port}`));
