export type CinemaAspect = '16:9' | '9:16' | '2.39:1'
export type CameraMotion = 'push' | 'pull' | 'pan-left' | 'pan-right' | 'still'
export type CinemaLook = 'natural' | 'noir' | 'dream' | 'documentary'
export interface MediaAsset { id: string; url: string; origin: 'upload' | 'local-model' | 'sample'; prompt?: string }
export interface CinemaShot { id: string; title: string; prompt: string; duration: 4 | 6 | 8; motion: CameraMotion; image?: MediaAsset }
export interface CinemaProject { version: 1; title: string; aspect: CinemaAspect; look: CinemaLook; continuity: string; music: boolean; shots: CinemaShot[] }
export interface CinemaMeta { image: boolean; imageModel: string; message: string }
export interface CinemaJob { id: string; kind: 'image' | 'export'; state: 'working' | 'ready' | 'error'; message: string; started: number; asset?: MediaAsset; files?: { label: string; url: string }[]; error?: string }
export interface ShotRequest { prompt: string; aspect: CinemaAspect; look: CinemaLook; continuity: string; seed: number }
export const LOOKS: Record<CinemaLook, string> = {
  natural: 'Photorealistic cinematic photography. Natural light, subtle film grain, realistic physical detail, restrained color palette, shallow depth of field when appropriate.',
  noir: 'Cinematic black and white photography, dramatic chiaroscuro, deep shadows, practical lighting, fine film grain, realistic physical detail.',
  dream: 'Cinematic magical realism, soft atmospheric light, rich but restrained colors, ethereal haze, tactile physical materials. Dreamlike, not a diagram or text slide.',
  documentary: 'Observational documentary photography. Authentic environment, available light, natural colors, realistic texture, candid composition.',
}
export const MOTIONS: Record<CameraMotion, string> = { push: 'Slow, steady camera push toward the subject.', pull: 'Slow camera pull back, revealing the environment.', 'pan-left': 'Smooth camera pan to the left.', 'pan-right': 'Smooth camera pan to the right.', still: 'Locked-off camera. Let the subject and environment move naturally.' }
