import { Canvas } from 'skia-canvas'
import { canvasMeasurer } from './measure.js'
/** Default Node measurer backed by skia-canvas. */
export const skiaMeasurer = canvasMeasurer(new Canvas(8, 8).getContext('2d'))
