import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { MathUtils, type Group } from 'three'
import { musicAssets } from '../../data/musicAssets'
import type { MusicAsset } from '../../types/music'

const DEBUG = true

const composition = {
  island: { scale: 1.85, position: [0, -0.12, 0] },
  rainbow: { scale: 0.48, position: [0.12, 1.78, -1.9] },
  lollipop: { scale: 0.48, position: [1.18, 1.34, 0.92] },
  mushrooms: { scale: 0.5, position: [-1.28, 0.75, -0.48] },
  cat: { scale: 0.3, position: [-0.48, 1.73, 0.92] },
} as const

if (DEBUG) {
  console.table({
    Island: composition.island,
    Rainbow: composition.rainbow,
    Lollipop: composition.lollipop,
    Mushrooms: composition.mushrooms,
    Cat: composition.cat,
  })
}

type SweetIslandProps = {
  onSelectAsset: (item: MusicAsset) => void
}

type InteractiveModelProps = {
  asset: MusicAsset
  children: ReactNode
  name: string
  position: readonly [number, number, number]
  rotation?: readonly [number, number, number]
  scale: number
  floatAmplitude?: number
  floatSpeed?: number
  onSelect: (item: MusicAsset) => void
}

function InteractiveModel({
  asset,
  children,
  name,
  position,
  rotation,
  scale,
  floatAmplitude = 0,
  floatSpeed = 1,
  onSelect,
}: InteractiveModelProps) {
  const feedback = useRef<Group>(null)
  const selectionTimer = useRef<number | null>(null)
  const [hovered, setHovered] = useState(false)
  const [pressed, setPressed] = useState(false)

  useEffect(() => () => {
    if (selectionTimer.current !== null) window.clearTimeout(selectionTimer.current)
  }, [])

  useFrame(({ clock }, delta) => {
    if (!feedback.current) return
    const easing = 1 - Math.exp(-delta * 14)
    const targetScale = pressed ? 1.13 : hovered ? 1.05 : 1
    const currentScale = feedback.current.scale.x
    feedback.current.scale.setScalar(MathUtils.lerp(currentScale, targetScale, easing))
    const floatOffset = Math.sin(clock.elapsedTime * floatSpeed) * floatAmplitude
    feedback.current.position.y = MathUtils.lerp(
      feedback.current.position.y,
      floatOffset + (pressed ? 0.12 : 0),
      easing,
    )
  })

  const selectModel = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    setPressed(true)
    if (selectionTimer.current !== null) window.clearTimeout(selectionTimer.current)
    selectionTimer.current = window.setTimeout(() => {
      setPressed(false)
      onSelect(asset)
    }, 180)
  }

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <group
        ref={feedback}
        name={name}
        userData={{ musicAssetId: asset.id }}
        onClick={selectModel}
        onPointerOver={(event) => {
          event.stopPropagation()
          setHovered(true)
        }}
        onPointerOut={() => setHovered(false)}
      >
        {children}
      </group>
    </group>
  )
}

const catAsset = musicAssets.find((item) => item.id === 'work-020')!
const lollipopAsset = musicAssets.find((item) => item.id === 'work-005')!
const rainbowAsset = musicAssets.find((item) => item.id === 'work-028')!

export function SweetIsland({ onSelectAsset }: SweetIslandProps) {
  const island = useGLTF('/music-world/models/sweet/Island.glb')
  const lollipop = useGLTF('/music-world/models/sweet/Lollipop.glb')
  const mushrooms = useGLTF('/music-world/models/sweet/Mushrooms.glb')
  const rainbow = useGLTF('/music-world/models/sweet/Rainbow.glb')
  const cat = useGLTF('/music-world/models/sweet/Marsey.glb')
  const islandWorld = useRef<Group>(null)

  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    if (islandWorld.current) islandWorld.current.position.y = Math.sin(time * 0.55) * 0.08
  })

  return (
    <group name="SweetIsland">
      {/* Background atmosphere: the supplied rainbow GLB also contains its clouds. */}
      <InteractiveModel
        asset={rainbowAsset}
        name="RainbowMusicModel"
        position={composition.rainbow.position}
        scale={composition.rainbow.scale}
        rotation={[Math.PI / 2, 0, 0]}
        onSelect={onSelectAsset}
      >
        <primitive object={rainbow.scene} scale={45} />
      </InteractiveModel>

      {/* Foreground diorama: decorations move with the floating island. */}
      <group ref={islandWorld}>
        <group position={composition.island.position} scale={composition.island.scale}>
          <primitive object={island.scene} scale={3} position={[0, -1.45, 0]} />
        </group>

        <InteractiveModel
          asset={lollipopAsset}
          name="LollipopMusicModel"
          position={composition.lollipop.position}
          scale={composition.lollipop.scale}
          rotation={[0, -Math.PI / 2, -0.08]}
          floatAmplitude={0.08}
          floatSpeed={1.1}
          onSelect={onSelectAsset}
        >
          <primitive object={lollipop.scene} scale={0.3} />
        </InteractiveModel>

        <group
          position={composition.mushrooms.position}
          scale={composition.mushrooms.scale}
          rotation={[0, 0.5, 0]}
        >
          <primitive object={mushrooms.scene} scale={2.43} position={[0.2, 2, 0]} />
        </group>

        <InteractiveModel
          asset={catAsset}
          name="CatMusicModel"
          scale={composition.cat.scale}
          position={composition.cat.position}
          rotation={[0.02, 0, 0]}
          onSelect={onSelectAsset}
        >
          <primitive object={cat.scene} />
        </InteractiveModel>
      </group>
    </group>
  )
}

useGLTF.preload('/music-world/models/sweet/Island.glb')
useGLTF.preload('/music-world/models/sweet/Lollipop.glb')
useGLTF.preload('/music-world/models/sweet/Mushrooms.glb')
useGLTF.preload('/music-world/models/sweet/Rainbow.glb')
useGLTF.preload('/music-world/models/sweet/Marsey.glb')
