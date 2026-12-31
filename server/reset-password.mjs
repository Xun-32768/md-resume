import bcrypt from 'bcryptjs'
import { db } from './db.mjs'

const [, , username, newPassword] = process.argv

if (!username || !newPassword) {
  console.error('用法: node server/reset-password.mjs <用户名> <新密码>')
  process.exit(1)
}

if (newPassword.length < 6 || newPassword.length > 64) {
  console.error('错误: 新密码长度需在 6～64 个字符之间')
  process.exit(1)
}

const user = db
  .prepare('SELECT id, username FROM users WHERE lower(username) = lower(?)')
  .get(username.trim())

if (!user) {
  console.error(`错误: 未找到用户「${username}」`)
  process.exit(1)
}

const hash = await bcrypt.hash(newPassword, 10)
db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id)
console.log(`已成功重置用户「${user.username}」的登录密码。`)
db.close()
