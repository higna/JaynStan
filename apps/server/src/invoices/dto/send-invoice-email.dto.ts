import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';

export class SendInvoiceEmailDto {
  @IsOptional() @IsEmail() @MaxLength(320)
  email?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  message?: string;

  @IsString() @MaxLength(8_000_000)
  pdfBase64!: string;
}
