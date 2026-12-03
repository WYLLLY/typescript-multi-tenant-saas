import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, IsUUID, Length, Matches } from 'class-validator';
export class OrganizationInput {
  @IsString() @Length(1, 100) @Matches(/\S/) name!: string;
  @IsString() @Length(1, 80) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/) slug!: string;
}
export class OrganizationNameInput {
  @IsString() @Length(1, 100) @Matches(/\S/) name!: string;
}
export class TeamInput {
  @IsString() @Length(1, 160) @Matches(/\S/) name!: string;
}
export class UserInput {
  @IsUUID() userId!: string;
}
export class RoleInput {
  @IsIn(['ADMIN', 'MEMBER', 'VIEWER']) role!: 'ADMIN' | 'MEMBER' | 'VIEWER';
}
export class InvitationInput extends RoleInput {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @Length(3, 254)
  email!: string;
}
