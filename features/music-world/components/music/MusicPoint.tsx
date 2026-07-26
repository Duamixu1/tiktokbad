import { useRef } from 'react'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import type { MusicAsset } from '../../types/music'

type MusicPointProps = {
  item: MusicAsset
  index: number
  onSelect: (item: MusicAsset) => void
}

export function MusicPoint({ item, index, onSelect }: MusicPointProps) {
  const point = useRef<Group>(null)
  const position = item.position ?? [0, 0, 0]

  useFrame(({ clock }) => {
    if (!point.current) return
    point.current.position.y =
      position[1] + Math.sin(clock.elapsedTime * 1.4 + index * 1.8) * 0.1
  })

  return (
    <group ref={point} position={position}>
      <Html center zIndexRange={[20, 0]}>
        <button
          className="music-point"
          type="button"
          aria-label={`打开${item.title}视频`}
          onClick={() => onSelect(item)}
        >
          <span aria-hidden="true">{item.icon}</span>
        </button>
      </Html>
    </group>
  )
}
