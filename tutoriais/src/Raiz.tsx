import { Composition } from 'remotion';
import { Tutorial } from './Tutorial';
import { FPS, linhaDoTempo, type Manifesto } from './tempo';

// Um vídeo por render: renderizar.mjs passa o manifesto (falas, durações e
// focos) como inputProps, e a duração sai da linha do tempo.
export const Raiz: React.FC = () => (
  <Composition
    id="Tutorial"
    component={Tutorial}
    width={1920}
    height={1080}
    fps={FPS}
    durationInFrames={FPS * 50}
    defaultProps={{ manifesto: null as unknown as Manifesto }}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.ceil(linhaDoTempo(props.manifesto).total * FPS) })}
  />
);
