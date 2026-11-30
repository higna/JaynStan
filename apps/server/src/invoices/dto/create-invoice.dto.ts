import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEmail, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, registerDecorator, ValidateNested, type ValidationOptions } from 'class-validator';
import { INVOICE_TEMPLATES, type InvoiceTemplate } from './upsert-business.dto.js';

function IsHalfUnitIncrement(options?: ValidationOptions): PropertyDecorator {
  return (target, propertyKey) => registerDecorator({
    name: 'isHalfUnitIncrement',
    target: target.constructor,
    propertyName: String(propertyKey),
    options,
    validator: {
      validate(value: unknown) {
        return typeof value === 'number' && Number.isInteger(value * 2);
      },
      defaultMessage: () => 'quantity must use half-unit increments (for example, 1, 1.5, or 2).',
    },
  });
}

export class InvoiceIncludedDetailDto {
  @IsString() @Length(1, 180) name!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
}

export class InvoiceLineDto {
  @IsOptional() @IsUUID() serviceId?: string;
  @IsString() @Length(1, 180) name!: string;
  @IsNumber({ maxDecimalPlaces: 1 }) @IsHalfUnitIncrement() @Min(0.5) @Max(100000) quantity!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(1000000000) unitPrice!: number;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => InvoiceIncludedDetailDto)
  details?: InvoiceIncludedDetailDto[];
}

export class CreateInvoiceDto {
  @IsString() @Length(2, 180) clientName!: string;
  @IsOptional() @IsEmail() @MaxLength(320) clientEmail?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) clientAddress?: string | null;
  @IsDateString() issueDate!: string;
  @IsOptional() @IsDateString() dueDate?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) notes?: string | null;
  @IsOptional() @IsIn(['bank_transfer', 'cash', 'card', 'mobile_money', 'cheque', 'other']) paymentMethod?: string | null;
  @IsOptional() @IsString() @MaxLength(1200) paymentDetails?: string | null;
  @IsOptional() @IsIn(INVOICE_TEMPLATES) template?: InvoiceTemplate;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => InvoiceLineDto)
  items!: InvoiceLineDto[];
}
