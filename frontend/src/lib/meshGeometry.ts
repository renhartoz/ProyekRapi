export interface ProjectedNode {
  x: number
  y: number
  z: number
  depthFactor: number
  row: number
  col: number
}

export interface DepthSortedEdge {
  from: ProjectedNode
  to: ProjectedNode
  avgZ: number
  depthFactor: number
}

export interface ViewportMeshScale {
  scale: number
  amplitude: number
  cols: number
  rows: number
}

export interface RibbonLatticeParams {
  width: number
  height: number
  time: number
  pointerX: number
  pointerY: number
  scrollY: number
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, finiteOr(value, min)))
}

export function computeViewportScale(width: number, height: number): ViewportMeshScale {
  const safeWidth = Math.max(finiteOr(width, 1), 1)
  const safeHeight = Math.max(finiteOr(height, 1), 1)

  if (safeWidth < 768) {
    return {
      scale: Math.min(safeWidth * 0.36, safeHeight * 0.55),
      amplitude: 0.38,
      cols: 14,
      rows: 8,
    }
  }

  return {
    scale: Math.min(safeWidth * 0.3, safeHeight * 0.52),
    amplitude: 0.28,
    cols: 22,
    rows: 10,
  }
}

export function projectRibbonLattice(params: RibbonLatticeParams): {
  nodes: ProjectedNode[]
  edges: DepthSortedEdge[]
} {
  const width = Math.max(finiteOr(params.width, 1), 1)
  const height = Math.max(finiteOr(params.height, 1), 1)
  const time = finiteOr(params.time, 0)
  const pointerX = finiteOr(params.pointerX, 0)
  const pointerY = finiteOr(params.pointerY, 0)
  const scrollY = finiteOr(params.scrollY, 0)
  const { scale, amplitude, cols, rows } = computeViewportScale(width, height)

  const clampedPointerX = clamp(pointerX, -1.5, 1.5)
  const clampedPointerY = clamp(pointerY, -1.5, 1.5)
  const boundedScroll = clamp(scrollY, -2400, 2400)
  const scrollAngle = boundedScroll * 0.00045

  const rotY = -0.24 + clampedPointerX * 0.28 + scrollAngle * 0.4
  const rotX = 0.42 + clampedPointerY * 0.22 + scrollAngle * 0.35
  const rotZ = -0.14 + clampedPointerX * 0.06

  const cosX = Math.cos(rotX)
  const sinX = Math.sin(rotX)
  const cosY = Math.cos(rotY)
  const sinY = Math.sin(rotY)
  const cosZ = Math.cos(rotZ)
  const sinZ = Math.sin(rotZ)

  const cameraDistance = 4
  const centerX = width * 0.5 + clampedPointerX * width * 0.035
  const centerY = height * 0.5 + clampedPointerY * height * 0.03 - boundedScroll * 0.015

  const grid: ProjectedNode[][] = []
  const allNodes: ProjectedNode[] = []
  let minZ = Infinity
  let maxZ = -Infinity

  for (let row = 0; row < rows; row += 1) {
    const v = rows > 1 ? (row / (rows - 1)) * 2 - 1 : 0
    const rowNodes: ProjectedNode[] = []

    for (let col = 0; col < cols; col += 1) {
      const u = cols > 1 ? (col / (cols - 1)) * 2 - 1 : 0

      const x0 = u * 1.15
      const y0 =
        v * 0.42 +
        Math.sin(u * Math.PI * 1.15 + time * 0.45) * amplitude * 0.55 +
        Math.cos(v * Math.PI * 0.8 + u * 1.4 - time * 0.35) * amplitude * 0.3
      const z0 =
        Math.cos(u * Math.PI * 1.35 + time * 0.4) * amplitude * 0.6 +
        Math.sin((u + v) * Math.PI * 0.75 + time * 0.25) * amplitude * 0.35

      const y1 = y0 * cosX - z0 * sinX
      const z1 = y0 * sinX + z0 * cosX

      const x2 = x0 * cosY + z1 * sinY
      const z2 = -x0 * sinY + z1 * cosY

      const x3 = x2 * cosZ - y1 * sinZ
      const y3 = x2 * sinZ + y1 * cosZ
      const z3 = z2

      const distFromCamera = Math.max(0.6, cameraDistance - z3)
      const perspective = cameraDistance / distFromCamera

      if (z3 < minZ) minZ = z3
      if (z3 > maxZ) maxZ = z3

      const node: ProjectedNode = {
        x: centerX + x3 * scale * perspective,
        y: centerY + y3 * scale * perspective,
        z: z3,
        depthFactor: 0.6,
        row,
        col,
      }

      rowNodes.push(node)
      allNodes.push(node)
    }

    grid.push(rowNodes)
  }

  const zRange = maxZ - minZ
  for (const node of allNodes) {
    node.depthFactor =
      zRange > 1e-6 ? clamp(0.15 + ((node.z - minZ) / zRange) * 0.85, 0.15, 1) : 0.6
  }

  const edges: DepthSortedEdge[] = []
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const current = grid[row][col]
      if (col + 1 < cols) {
        const right = grid[row][col + 1]
        edges.push({
          from: current,
          to: right,
          avgZ: (current.z + right.z) * 0.5,
          depthFactor: (current.depthFactor + right.depthFactor) * 0.5,
        })
      }
      if (row + 1 < rows) {
        const below = grid[row + 1][col]
        edges.push({
          from: current,
          to: below,
          avgZ: (current.z + below.z) * 0.5,
          depthFactor: (current.depthFactor + below.depthFactor) * 0.5,
        })
      }
    }
  }

  edges.sort((a, b) => a.avgZ - b.avgZ)
  allNodes.sort((a, b) => a.z - b.z)

  return {
    nodes: allNodes,
    edges,
  }
}
