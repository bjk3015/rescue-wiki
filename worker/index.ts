export default {
  fetch(request) {
    if (new URL(request.url).pathname !== '/api/health') {
      return Response.json({ error: 'Not Found' }, { status: 404 })
    }

    if (request.method !== 'GET') {
      return Response.json(
        { error: 'Method Not Allowed' },
        { status: 405, headers: { Allow: 'GET' } },
      )
    }

    return Response.json({ status: 'ok' })
  },
} satisfies ExportedHandler
