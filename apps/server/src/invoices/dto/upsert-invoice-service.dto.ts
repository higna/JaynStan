import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Length, MaxLength, Min, ValidateNested } from 'class-validator';

export class InvoiceServiceItemDto {
  @IsString() @Length(2, 180) name!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) unitPrice?: number;
}

export class UpsertInvoiceServiceDto {
  @IsOptional() @IsString() @Length(1, 100) sectionName?: string;
  @IsString() @Length(2, 180) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsIn(['bundle', 'items']) pricingMode?: 'bundle' | 'items';
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => InvoiceServiceItemDto)
  subItems?: InvoiceServiceItemDto[];
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) unitPrice!: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
