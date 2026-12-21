import { Route, Routes, useParams } from 'react-router-dom'
import { games, levels } from '../domain/models'
import { Lobby, EmptyDecks, Placeholder } from '../pages/ShellPages'
import { AppShell } from './AppShell'

function GameRoute({ title }: { title: string }) {
  const { game, level } = useParams()
  const valid = games.some(id => id === game) &&
    (level === undefined || levels.some(id => String(id) === level))
  return <Placeholder title={valid ? title : undefined} />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Lobby />} />
        <Route path="decks" element={<EmptyDecks />} />
        <Route path="create" element={<Placeholder title="创建卡组" />} />
        <Route path="studio" element={<Placeholder title="卡片工坊" />} />
        <Route path="decks/:deckId" element={<Placeholder title="卡组详情" />} />
        <Route path="games" element={<Placeholder title="选择游戏" />} />
        <Route path="games/:game/levels" element={<GameRoute title="关卡地图" />} />
        <Route path="games/:game/play/:level" element={<GameRoute title="游戏" />} />
        <Route path="games/:game/result/:level" element={<GameRoute title="结算" />} />
        <Route path="*" element={<Placeholder />} />
      </Route>
    </Routes>
  )
}
