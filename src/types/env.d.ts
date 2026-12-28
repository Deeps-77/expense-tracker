// Expo inlines statically referenced `process.env.EXPO_PUBLIC_*` values at
// bundle time. Only declare the public variables this app reads.
declare const process: {
  env: {
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?: string;
  };
};
