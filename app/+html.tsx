import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="ru" translate="no">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"
        />
        <meta name="theme-color" content="#0B0F16" />
        <meta name="description" content="ChatPay — защищённый мессенджер для команд" />
        {/* Запрещаем Google Chrome автоматически переводить страницу */}
        <meta name="google" content="notranslate" />
        <ScrollViewStyleReset />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              html, body, #root { height: 100%; min-height: 100%; }
              body {
                margin: 0;
                background: #0B0F16;
                -webkit-tap-highlight-color: transparent;
                -webkit-font-smoothing: antialiased;
                text-rendering: optimizeLegibility;
                overscroll-behavior: none;
              }
              #root { display: flex; flex-direction: column; }
              ::selection { background: rgba(42, 171, 238, 0.35); }
              * { box-sizing: border-box; }
              ::-webkit-scrollbar { width: 10px; height: 10px; }
              ::-webkit-scrollbar-track { background: transparent; }
              ::-webkit-scrollbar-thumb {
                background: rgba(128, 140, 155, 0.35);
                border: 2px solid transparent;
                border-radius: 10px;
                background-clip: content-box;
              }
              ::-webkit-scrollbar-thumb:hover { background: rgba(128, 140, 155, 0.55); background-clip: content-box; }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
