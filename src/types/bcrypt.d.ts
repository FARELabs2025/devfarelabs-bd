declare module "bcrypt" {
  interface BcryptModule {
    compare(data: string | Buffer, encrypted: string): Promise<boolean>;
    hash(data: string | Buffer, saltOrRounds: string | number): Promise<string>;
  }

  const bcrypt: BcryptModule;
  export default bcrypt;
}
