import {
  ApiProperty as Field,
  ApiPropertyOptional as Optional,
} from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator'
import type { Mapping, Mode } from '@topup/shared'
export class Version {
  @Field() @IsInt() @Min(1) @Max(2147483647) version!: number
}
export class PriceInput extends Version {
  @Field() @IsIn(['RP', 'PERCENT']) mode!: Mode
  @Field() @Matches(/^\d{1,12}$/) markup!: string
}
class Choice extends Version {
  @Field() @IsUUID() id!: string
  @Field() @Length(1, 80) @Matches(/\S/) label!: string
}
export class ProductInput {
  @Optional()
  @ValidateIf((_, v) => v !== undefined)
  @IsInt()
  @Min(1)
  version?: number
  @Field() @Length(1, 80) @Matches(/\S/) name!: string
  @Field() @Length(1, 80) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) slug!: string
  @Field() @Length(1, 50) @Matches(/\S/) category!: string
  @Field() @Length(1, 40) @Matches(/\S/) icon!: string
  @Field({ type: [String] })
  @IsArray()
  @ArrayMaxSize(30)
  @Length(1, 80, { each: true })
  aliases!: string[]
  @Field() @IsInt() @Min(0) @Max(99999) sort!: number
  @Field() @Length(1, 500) @Matches(/\S/) guide!: string
  @Field() @IsIn(['ID', 'ID_ZONE', 'ID_PIPE_ZONE']) mapping!: Mapping
  @Field() @Matches(/^\d{1,32}$/) example!: string
  @Field() @IsString() @Matches(/^\d{0,16}$/) zone!: string
  @Field({ type: [Choice] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique((s: Choice) => s?.id)
  @ValidateNested({ each: true })
  @Type(() => Choice)
  choices!: Choice[]
}
