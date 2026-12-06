export const searchPath = '/search'
export const categoriesPath = '/categories'
export const categoryPath = (code: string) => `${categoriesPath}/${code}`
export const equipmentPath = (slug: string) => `/equipment/${slug}`
