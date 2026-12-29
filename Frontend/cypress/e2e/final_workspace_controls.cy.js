const rows = Array.from({ length: 9 }, (_, i) => ({
  orderId: 'fixture-' + i, orderID: 'fixture-' + i, trackingReference: 'TEST-REF-' + i, status: 'confirmed', date: '2026-01-01'
}))
const button = (label) => cy.contains('button', new RegExp('^' + label + '$'))
const onlyFirst = () => {
  cy.contains('TEST-REF-0').should('be.visible')
  cy.contains('TEST-REF-8').should('not.exist')
}
function session(role) {
  cy.intercept('GET', '**/api/user/session', {
    body: { user: { role, userid: 'fixture', email: 'fixture@example.test' },
      expiresAt: new Date(Date.now() + 60_000).toISOString() }
  })
  cy.intercept('GET', '**/api/notifications/unread', { body: { unread: 0 } })
}

describe('Public header and workspace reset controls', () => {
  it('places appearance before account actions on desktop and in the mobile menu', () => {
    cy.visit('/')
    cy.get('[aria-label="Account controls"]:visible').children().then(($controls) => {
      expect($controls[0].getAttribute('aria-label')).to.equal('Switch to dark mode')
      expect($controls[1].textContent).to.equal('Sign in')
      expect($controls[2].textContent).to.equal('Create account')
    })
    cy.get('[aria-label="Switch to dark mode"]:visible').click()
    cy.visit('/tracking')
    cy.get('html').should('have.attr', 'data-theme', 'dark')
    cy.viewport(320, 800)
    cy.get('[aria-label="Switch to light mode"]:visible').should('have.length', 1)
    cy.get('button[aria-controls="public-menu"]').should('be.visible').click()
    cy.get('[aria-label="Account controls"]:visible').find('button').should('have.attr', 'aria-label', 'Switch to light mode').click()
    cy.get('html').should('have.attr', 'data-theme', 'light')
    cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(320))
    cy.visit('/login')
    cy.get('[aria-label="Switch to dark mode"]:visible').should('have.length', 1)
  })

  it('clears the admin search, shipment options, URL and pagination', () => {
    session('admin')
    cy.intercept('GET', '**/api/ops/admin/hubs?*', { body: { items: [{ _id: 'pune', name: 'Pune' }] } })
    cy.intercept('GET', '**/api/ops/admin/shipments?*', (req) => {
      const { offset, q, status } = req.query
      req.alias = offset === '12' ? 'next' : status ? 'applied' : q ? 'deepLink' : 'cleared'
      req.reply({ items: [], total: 30, limit: 12 })
    })
    cy.visit('/admin/shipments?q=example&hub=pune')
    cy.wait('@deepLink').its('request.query.q').should('eq', 'example')
    cy.get('[name=status]').select('confirmed')
    button('Apply filters').click()
    cy.wait('@applied').its('request.query.status').should('eq', 'confirmed')
    button('Next').click()
    cy.wait('@next').its('request.query.offset').should('eq', '12')
    button('Clear filters').click()
    cy.wait('@cleared').its('request.query').should('deep.include', { offset: '0', limit: '12' })
      .then((query) => expect(Object.keys(query)).to.have.members(['offset', 'limit']))
    cy.location('pathname').should('eq', '/admin/shipments')
    cy.location('search').should('be.empty')
    cy.get('[name=q], [name=status], [name=hub]').each(($input) => cy.wrap($input).should('have.value', ''))
  })

  it('clears the hub search and pagination while retaining the current tab and hub', () => {
    session('hub manager')
    cy.intercept('GET', '**/api/ops/hub', { body: [{ _id: 'pune', name: 'Pune Hub', active: true }] })
    cy.intercept('GET', '**/api/ops/hub/pune/shipments?*', (req) => {
      const { tab, offset, q } = req.query
      req.alias = tab === 'receive' ? 'receive' : (offset === '12' ? 'next' : q ? 'inventory' : 'cleared')
      req.reply({ items: [], total: 30, limit: 12 })
    })
    cy.visit('/hub?hub=pune&tab=receive&q=example')
    cy.wait('@receive').its('request.query.tab').should('eq', 'receive')
    cy.contains('button', /^Inventory/).click()
    cy.wait('@inventory').its('request.query.tab').should('eq', 'inventory')
    button('Next').click()
    cy.wait('@next').its('request.query.offset').should('eq', '12')
    button('Clear filters').click()
    cy.wait('@cleared').its('request.query').should('deep.include', { tab: 'inventory', offset: '0', q: '' })
    cy.location('search').should('eq', '?hub=pune&tab=inventory')
    cy.get('[name=q]').should('have.value', '')
    cy.contains('button', /^Inventory/).should('have.attr', 'aria-pressed', 'true')
  })

  it('resets customer shipment search, status and pagination', () => {
    session('user')
    cy.intercept('POST', '**/api/graphql', { body: { data: { getOrdersByUser: rows } } })
    cy.visit('/orders')
    cy.get('input[type=search]').type('TEST-REF')
    cy.get('main select').select('confirmed')
    button('Next').click()
    cy.contains('Page 2 of 2').should('be.visible')
    button('Clear filters').click()
    cy.get('input[type=search], main select').each(($input) => cy.wrap($input).should('have.value', ''))
    cy.contains('Page 1 of 2').should('be.visible')
    onlyFirst()
  })

  it('clears the rider deep link and both assignment filters', () => {
    session('delivery agent')
    cy.intercept('GET', '**/api/agent/availability', { body: null })
    cy.intercept('GET', '**/api/agent/shipments?*', { body: rows })
    cy.visit('/agent?shipment=fixture-8')
    cy.get('main select').first().select('confirmed')
    cy.get('main select').last().select('active')
    cy.contains('TEST-REF-8').should('be.visible')
    button('Clear filters').click()
    cy.location('search').should('be.empty')
    cy.get('main select').each(($input) => cy.wrap($input).should('have.value', ''))
    onlyFirst()
  })

  it('confirms clearing, handles errors, and synchronizes the bell before refreshing the inbox', () => {
    session('user')
    cy.intercept('POST', '**/api/graphql', { body: { data: { getOrdersByUser: [] } } })
    const clearBefore = '2026-01-02T00:00:00.000Z'
    const note = { _id: 'record', title: 'Shipment confirmed', message: 'Your shipment is confirmed.',
      type: 'confirmed', orderID: 'synthetic-order', createdAt: '2026-01-01T00:00:00Z' }
    let cleared = false
    cy.intercept('GET', '**/api/notifications/unread', (req) => req.reply({ unread: cleared ? 0 : 1 }))
    cy.intercept('GET', '**/api/notifications?*', (req) => req.reply({
      delay: cleared ? 2000 : 0,
      body: { items: cleared ? [] : [note], unread: cleared ? 0 : 1, more: false, clearBefore }
    }))
    cy.intercept({method: 'POST', url: '**/api/notifications/clear-all', times: 1}, { statusCode: 400, body: { message: 'Try clearing again.' } })
    cy.visit('/dashboard')
    cy.get('[aria-label="Notifications (1 unread)"]').click()
    button('Clear all').click()
    cy.get('dialog[open]').within(() => button('Keep notifications').click())
    cy.contains('Shipment confirmed').should('be.visible')
    button('Clear all').click()
    cy.get('dialog[open]').within(() => button('Clear all').click())
    cy.contains('[role=alert]', 'Try clearing again.').should('be.visible')
    cy.intercept('POST', '**/api/notifications/clear-all', (req) => {
      expect(req.body).to.deep.equal({ clearBefore })
      cleared = true
      req.reply({ items: [], unread: 0, more: false, clearBefore })
    })
    cy.contains('button', /^Clear all$/).click()
    cy.get('dialog[open]').within(() => button('Clear all').click())
    cy.get('[aria-label="Notifications (0 unread)"]').should('exist')
    cy.contains('You have no notifications.').should('be.visible')
    cy.reload()
    cy.get('[aria-label="Notifications (0 unread)"]').click()
    cy.contains('You have no notifications.').should('be.visible')
  })
})
