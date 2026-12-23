// Only the operations used by the bundled U2-NetP and FacePortrait exports.
export type Step = { inputs: string[]; output: string } & (
  | { op: 'Conv'; shape: [number, number, number, number]; depthwise: boolean; bias: boolean;
      stride: number; dilation: number; relu: boolean }
  | { op: 'Pad'; before: number; after: number }
  | { op: 'Resize'; size: number }
  | { op: 'Normalize'; channels: number; activate: boolean }
  | { op: 'MaxPool' | 'Concat' | 'Add' | 'Tanh' | 'Sigmoid' }
)

export type RedrawGraph = { input: string; segment: boolean; steps: Step[] }
