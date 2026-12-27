import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import {
  MSAL_INSTANCE,
  MSAL_INTERCEPTOR_CONFIG,
  MsalBroadcastService,
  MsalInterceptor,
  MsalInterceptorConfiguration,
  MsalService
} from '@azure/msal-angular';
import { AccountInfo, BrowserCacheLocation, InteractionType, PublicClientApplication } from '@azure/msal-browser';
import { ENTRA_CONFIG, EntraConfig } from './entra-config';
import { API_BASE_URL, Client } from '../api/generated/work-orders-api';

export function createMsalInstance(config: EntraConfig): PublicClientApplication {
  return new PublicClientApplication({
    auth: {
      clientId: config.spaClientId,
      authority: `https://login.microsoftonline.com/${config.tenantId}`,
      redirectUri: window.location.origin,
      postLogoutRedirectUri: window.location.origin
    },
    cache: {
      cacheLocation: BrowserCacheLocation.LocalStorage
    }
  });
}

export function provideEntraAuthentication(config: EntraConfig, instance = createMsalInstance(config)): EnvironmentProviders {
  const apiScope = `api://${config.apiClientId}/access_as_user`;
  const interceptorConfig: MsalInterceptorConfiguration = {
    interactionType: InteractionType.Redirect,
    protectedResourceMap: new Map([[`${config.apiBaseUrl}/api/*`, [apiScope]]]),
    strictMatching: true
  };

  return makeEnvironmentProviders([
    { provide: ENTRA_CONFIG, useValue: config },
    { provide: API_BASE_URL, useValue: config.apiBaseUrl },
    { provide: MSAL_INSTANCE, useValue: instance },
    { provide: MSAL_INTERCEPTOR_CONFIG, useValue: interceptorConfig },
    { provide: HTTP_INTERCEPTORS, useClass: MsalInterceptor, multi: true },
    provideHttpClient(withInterceptorsFromDi()),
    Client,
    MsalService,
    MsalBroadcastService
  ]);
}

export function pickDefaultAccount(instance: PublicClientApplication, preferred?: AccountInfo | null): void {
  const account = preferred ?? instance.getActiveAccount() ?? instance.getAllAccounts()[0] ?? null;
  if (account) instance.setActiveAccount(account);
}
