import { ImageResponse } from 'next/og';

// iOS no acepta SVG como icono de pantalla de inicio: pide un PNG de 180x180. En vez de guardar un
// binario en el repo, Next lo dibuja en la compilación con este componente (mismo verde y "QA" que icon.svg).
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#22c55e',
        color: '#03140a',
        fontSize: 88,
        fontWeight: 700,
      }}
    >
      QA
    </div>,
    size,
  );
}
