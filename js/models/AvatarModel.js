import { EventEmitter } from '../utils/EventEmitter.js';

/**
 * MODEL — Estat expressiu de l'avatar (no el 3D en si, sinó "què ha de fer").
 * La Vista 3D (SceneView) llegeix aquest estat i l'aplica al rig.
 *
 * Esdeveniments: 'emotion-changed', 'listening-changed'
 */
export class AvatarModel extends EventEmitter {
  /** Emocions disponibles (mapades a blendshapes ARKit). */
  static EMOTIONS = ['neutral', 'happy', 'sad', 'surprised', 'angry', 'thoughtful', 'sympathetic'];

  constructor() {
    super();
    this._emotion = 'neutral';
    this._intensity = 1;      // força de l'emoció (0..1)
    this._isListening = false;
    this._speaking = false;
  }

  get emotion() { return this._emotion; }
  get intensity() { return this._intensity; }

  setEmotion(emotion, intensity = 1) {
    if (!AvatarModel.EMOTIONS.includes(emotion)) emotion = 'neutral';
    if (this._emotion !== emotion || this._intensity !== intensity) {
      this._emotion = emotion;
      this._intensity = Math.max(0, Math.min(1, intensity));
      this.emit('emotion-changed', { emotion, intensity: this._intensity });
    }
  }

  get isListening() { return this._isListening; }
  setListening(v) {
    if (this._isListening !== v) {
      this._isListening = v;
      this.emit('listening-changed', v);
    }
  }

  get isSpeaking() { return this._speaking; }
  setSpeaking(v) {
    this._speaking = v;
    this.emit('speaking-changed', v);
  }
}
