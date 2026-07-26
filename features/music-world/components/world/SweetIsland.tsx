import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import type { Group } from 'three'
import { MusicPoint } from '../music/MusicPoint'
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

const sweetWorldAssets = musicAssets.filter((item) => item.theme === 'sweet' && item.position)

function MusicPointLayer({ onSelectAsset }: SweetIslandProps) {
  return (
    <group name="MusicPointLayer">
      {sweetWorldAssets.map((item, index) => (
        <MusicPoint key={item.id} item={item} index={index} onSelect={onSelectAsset} />
      ))}
    </group>
  )
}

export function SweetIsland({ onSelectAsset }: SweetIslandProps) {
  const island = useGLTF('/music-world/models/sweet/Island.glb')
  const lollipop = useGLTF('/music-world/models/sweet/Lollipop.glb')
  const mushrooms = useGLTF('/music-world/models/sweet/Mushrooms.glb')
  const rainbow = useGLTF('/music-world/models/sweet/Rainbow.glb')
  const cat = useGLTF('/music-world/models/sweet/Marsey.glb')
  const islandWorld = useRef<Group>(null)
  const lollipopFloat = useRef<Group>(null)

  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    if (islandWorld.current) islandWorld.current.position.y = Math.sin(time * 0.55) * 0.08
    if (lollipopFloat.current) lollipopFloat.current.position.y = Math.sin(time * 1.1) * 0.08
  })

  return (
    <group name="SweetIsland">
      {/* Background atmosphere: the supplied rainbow GLB also contains its clouds. */}
      <group
        position={composition.rainbow.position}
        scale={composition.rainbow.scale}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <primitive
          object={rainbow.scene}
          scale={45}
        />
      </group>

      {/* Foreground diorama: decorations move with the floating island. */}
      <group ref={islandWorld}>
        <group position={composition.island.position} scale={composition.island.scale}>
          <primitive object={island.scene} scale={3} position={[0, -1.45, 0]} />
        </group>

        <group
          position={composition.lollipop.position}
          scale={composition.lollipop.scale}
          rotation={[0, -Math.PI / 2, -0.08]}
        >
          <group ref={lollipopFloat}>
            <primitive object={lollipop.scene} scale={0.3} />
          </group>
        </group>

        <group
          position={composition.mushrooms.position}
          scale={composition.mushrooms.scale}
          rotation={[0, 0.5, 0]}
        >
          <primitive object={mushrooms.scene} scale={2.43} position={[0.2, 2, 0]} />
        </group>

        <primitive
          object={cat.scene}
          scale={composition.cat.scale}
          position={composition.cat.position}
          rotation={[0.02, 0, 0]}
        />

        <MusicPointLayer onSelectAsset={onSelectAsset} />
      </group>
    </group>
  )
}

useGLTF.preload('/music-world/models/sweet/Island.glb')
useGLTF.preload('/music-world/models/sweet/Lollipop.glb')
useGLTF.preload('/music-world/models/sweet/Mushrooms.glb')
useGLTF.preload('/music-world/models/sweet/Rainbow.glb')
useGLTF.preload('/music-world/models/sweet/Marsey.glb')
