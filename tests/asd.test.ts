import { expect, test } from '../fixtures/base'

const TODO_APP_URL = 'https://forhemer.github.io/React-Todo-List/'

test('opens the React todo app', async ({ page }) => {
  await page.goto(TODO_APP_URL)

  await expect(page).toHaveURL(/forhemer\.github\.io\/React-Todo-List/)
  await expect(page).not.toHaveTitle('')
  await expect(page.locator('body')).toBeVisible()
})
