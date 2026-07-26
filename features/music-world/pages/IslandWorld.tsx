import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import { Vector3 } from 'three'
import { SweetIsland } from '../components/world/SweetIsland'
import { VideoDetailSheet } from '../components/video/VideoDetailSheet'
import { CollectionPage } from './CollectionPage'
import { musicAssets } from '../data/musicAssets'
import type { MusicAsset } from '../types/music'

type IslandWorldProps = {
  onBack: () => void
  assets?: MusicAsset[]
}

const cameraDestination = new Vector3(0, 13.8, 13.8)
const cameraTarget = new Vector3(0, 0.55, 0)

function CameraEntrance({ userMovedCamera }: { userMovedCamera: React.RefObject<boolean> }) {
  const camera = useThree((state) => state.camera)
  const arriving = useRef(true)

  useEffect(() => {
    camera.position.set(0, 4.2, 16)
  }, [camera])

  useFrame((_, delta) => {
    if (!arriving.current || userMovedCamera.current) return
    camera.position.lerp(cameraDestination, 1 - Math.exp(-delta * 1.6))
    camera.lookAt(cameraTarget)
    arriving.current = camera.position.distanceTo(cameraDestination) > 0.04
  })

  return null
}

export function IslandWorld({ onBack, assets }: IslandWorldProps) {
  const [mode, setMode] = useState<'world' | 'collection'>('world')
  const [activeAsset, setActiveAsset] = useState<MusicAsset>()
  const userMovedCamera = useRef(false)
  const closeVideo = useCallback(() => setActiveAsset(undefined), [])
  const sweetAssets = assets ?? musicAssets.filter((item) => item.theme === 'sweet')

  return (
    <section className={`island-world island-world--${mode}`} aria-label="甜系元气音乐岛">
      <button className="back-to-library" type="button" aria-label="返回书柜" onClick={onBack}>
        <span aria-hidden="true">←</span>
      </button>

      <nav className="island-mode-tabs" aria-label="音屿浏览模式">
        <button type="button" aria-pressed={mode === 'world'} onClick={() => setMode('world')}>
          <span aria-hidden="true">🌍</span>世界
        </button>
        <button type="button" aria-pressed={mode === 'collection'} onClick={() => setMode('collection')}>
          <span aria-hidden="true">♥</span>我的收藏
        </button>
      </nav>

      <Canvas
        camera={{ position: [0, 4.2, 16], fov: 40, near: 0.1, far: 100 }}
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: false }}
      >
        <color attach="background" args={['#f7cde2']} />
        <fog attach="fog" args={['#f7cde2', 12, 30]} />
        <ambientLight intensity={2} color="#ffe3f1" />
        <directionalLight
          position={[6, 10, 7]}
          intensity={1.35}
          color="#fff4d8"
        />
        <Suspense fallback={<Html center className="world-loader">岛屿生成中…</Html>}>
          <SweetIsland onSelectAsset={setActiveAsset} />
        </Suspense>
        <CameraEntrance userMovedCamera={userMovedCamera} />
        <OrbitControls
          makeDefault
          enablePan={false}
          enableDamping
          dampingFactor={0.08}
          minDistance={7}
          maxDistance={20}
          minPolarAngle={Math.PI * 0.12}
          maxPolarAngle={Math.PI * 0.48}
          target={[0, 0.55, 0]}
          onStart={() => {
            userMovedCamera.current = true
          }}
        />
      </Canvas>

      <p className={`island-hint ${mode === 'collection' ? 'is-hidden' : ''}`}>拖动探索 · 双指缩放</p>
      {mode === 'collection' && (
        <CollectionPage assets={sweetAssets} />
      )}
      {activeAsset && <VideoDetailSheet item={activeAsset} onClose={closeVideo} />}
    </section>
  )
}
