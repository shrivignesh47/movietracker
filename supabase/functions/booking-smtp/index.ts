import nodemailer from "npm:nodemailer@10.6.3";
import { bookingEmail } from "../_shared/booking-smtp.js";

Deno.serve((request) => bookingEmail(request, {
  BOOKING_SMTP_TOKEN: Deno.env.get("BOOKING_SMTP_TOKEN"),
  GMAIL_SMTP_USER: Deno.env.get("GMAIL_SMTP_USER"),
  GMAIL_SMTP_APP_PASSWORD: Deno.env.get("GMAIL_SMTP_APP_PASSWORD"),
}, nodemailer.createTransport));
