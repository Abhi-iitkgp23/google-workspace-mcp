import type { CredentialProvider, GoogleCredentials } from "../types.js";
import type { GoogleOAuth } from "./googleOAuth.js";

export function createCredentialProvider(options: {
  googleOAuth: GoogleOAuth;
  defaultPrincipal: string;
}): CredentialProvider {
  return {
    async getGoogleCredentials(principal?: string): Promise<GoogleCredentials> {
      return options.googleOAuth.getValidCredentials(principal ?? options.defaultPrincipal);
    },
  };
}
