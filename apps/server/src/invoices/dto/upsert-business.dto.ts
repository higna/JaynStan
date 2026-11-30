import { IsBoolean, IsEmail, IsIn, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';

export const INVOICE_TEMPLATES = ['classic', 'modern', 'minimal', 'bold', 'elegant'] as const;
export type InvoiceTemplate = (typeof INVOICE_TEMPLATES)[number];

export class UpsertBusinessDto {
  @IsString() @Length(2, 180) businessName!: string;
  @IsOptional() @IsEmail() @MaxLength(320) contactEmail?: string | null;
  @IsOptional() @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) address?: string | null;
  @IsOptional() @IsString() @Length(3, 3) @Matches(/^[A-Za-z]{3}$/) currency?: string;
  @IsOptional() @IsString() @MaxLength(120) bankName?: string | null;
  @IsOptional() @IsString() @MaxLength(40) accountNumber?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) taxPercentage?: number;
  @IsOptional() @IsBoolean() showBusinessName?: boolean;
  @IsOptional() @IsBoolean() showLogo?: boolean;
  @IsOptional() @IsBoolean() showWatermark?: boolean;
  @IsOptional() @IsBoolean() includeTax?: boolean;
  @IsOptional() @IsIn(INVOICE_TEMPLATES) template?: InvoiceTemplate;
}
