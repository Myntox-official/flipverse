import React, { useEffect, useRef, useState } from 'react';

interface WebGLBookRendererProps {
  imageUrl: string;
  flipProgress: number;
  direction?: 'next' | 'prev';
  width: number;
  height: number;
  className?: string;
}

const VERTEX_SHADER = `
  attribute vec2 aPosition;
  attribute vec2 aTexCoord;
  uniform float uCurl;
  uniform float uDir;
  varying vec2 vTexCoord;
  varying float vShade;

  void main() {
    vTexCoord = aTexCoord;
    float edgeDist = uDir > 0.0 ? (1.0 - aTexCoord.x) : aTexCoord.x;
    float bend = sin(edgeDist * 3.14159) * uCurl * 0.28;
    float xShift = aPosition.x - (uDir * uCurl * edgeDist * 0.35);
    float yShift = aPosition.y + bend * 0.14;
    vShade = 1.0 - (bend * 0.55);
    gl_Position = vec4(xShift, yShift, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  uniform sampler2D uTexture;
  varying vec2 vTexCoord;
  varying float vShade;

  void main() {
    vec4 color = texture2D(uTexture, vTexCoord);
    gl_FragColor = vec4(color.rgb * clamp(vShade, 0.55, 1.05), color.a);
  }
`;

export const WebGLBookRenderer: React.FC<WebGLBookRendererProps> = ({
  imageUrl,
  flipProgress,
  direction = 'next',
  width,
  height,
  className = ''
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglSupported, setWebglSupported] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
    if (!gl) {
      setWebglSupported(false);
      return;
    }

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };

    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    gl.useProgram(program);

    const cols = 16;
    const positions: number[] = [];
    const texCoords: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const x = u * 2 - 1;
      positions.push(x, -1, x, 1);
      texCoords.push(u, 1, u, 0);
      if (i < cols) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const texBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(texCoords), gl.STATIC_DRAW);
    const aTex = gl.getAttribLocation(program, 'aTexCoord');
    gl.enableVertexAttribArray(aTex);
    gl.vertexAttribPointer(aTex, 2, gl.FLOAT, false, 0, 0);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(gl.getUniformLocation(program, 'uCurl'), Math.max(0, Math.min(1, flipProgress)));
      gl.uniform1f(gl.getUniformLocation(program, 'uDir'), direction === 'next' ? 1.0 : -1.0);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    };
    img.src = imageUrl;

    return () => {
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    };
  }, [imageUrl, flipProgress, direction, width, height]);

  if (!webglSupported) {
    return (
      <img
        src={imageUrl}
        alt="Flipbook page"
        className={className}
        style={{ width, height, objectFit: 'contain' }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={className}
      aria-label="3D WebGL Flipbook Page"
    />
  );
};
