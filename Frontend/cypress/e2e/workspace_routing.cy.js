const workspaces = [
  ['user', '/dashboard', 'Your shipment overview'],
  ['admin', '/admin', 'Operations dashboard'],
  ['delivery agent', '/agent', 'Assigned shipments'],
  ['hub manager', '/hub', 'Hub workspace']
]

describe('Authenticated workspace routing', () => {
  for (const [role, destination, heading] of workspaces) {
    it(`routes the server-validated ${role} session to its workspace`, () => {
      cy.intercept('GET', '**/api/user/session', {
        delay: 100,
        body: { user: { role, userid: 'synthetic-id', email: 'workspace@example.test' },
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() }
      }).as('session')
      cy.intercept('GET', '**/api/notifications/unread', { body: { unread: 0 } })
      cy.intercept('POST', '**/api/graphql', { body: { data: { getOrdersByUser: [] } } })
      cy.intercept('GET', '**/api/ops/admin/dashboard', { body: { recentActivity: [], cashMinor: 0 } })
      cy.intercept('GET', '**/api/agent/availability', { body: null })
      cy.intercept('GET', '**/api/agent/shipments?*', { body: [] })
      cy.intercept('GET', '**/api/ops/hub', { body: [] })
      for (const path of ['/', '/login', '/register']) {
        cy.visit(path)
        cy.wait('@session')
        cy.location('pathname').should('eq', destination)
        cy.contains('h1', heading).should('be.visible')
        cy.contains('a:visible', 'LogisticPro').should('have.attr', 'href', destination)
      }
      cy.visit('/tracking')
      cy.wait('@session')
      cy.location('pathname').should('eq', '/tracking')
    })
  }

  it('migrates System to Light and persists the icon toggle', () => {
    cy.visit('/', { onBeforeLoad(win) { win.localStorage.setItem('logisticpro-appearance', 'system') } })
    cy.get('html').should('have.attr', 'data-theme', 'light')
    cy.get('button[aria-label="Switch to dark mode"]:visible').should('have.length', 1).click()
    cy.reload()
    cy.get('html').should('have.attr', 'data-theme', 'dark')
    cy.get('button[aria-label="Switch to light mode"]:visible').should('have.length', 1).click()
    cy.reload()
    cy.get('html').should('have.attr', 'data-theme', 'light')
  })

  it('keeps public pages usable during an outage and protects privileged pages', () => {
    cy.intercept('GET', '**/api/user/session', {statusCode: 503})
    cy.intercept('POST', '**/api/user/login', {statusCode: 500, body: 'Backend connection failed'})
    cy.visit('/')
    cy.contains('a', 'Sign in').should('be.visible').click()
    cy.get('#login-email').type('unavailable@example.test')
    cy.get('#login-password').type('synthetic-test-password', {log:false})
    cy.get('#login-btn').click()
    cy.get('[role=alert]').should('contain.text','temporarily unavailable')
    cy.visit('/admin')
    cy.contains('Could not check your session.').should('be.visible')
    cy.contains('h1', 'Operations dashboard').should('not.exist')
  })

  it('retains multiple managed hub selections and submits their IDs', () => {
    cy.intercept('GET', '**/api/user/session', {
      body: {user:{role:'admin',userid:'fixture',email:'admin@example.test'},expiresAt:new Date(Date.now()+60_000).toISOString()}
    })
    cy.intercept('GET', '**/api/notifications/unread', { body: { unread: 0 } })
    const manager = {_id:'manager',name:'Demo Manager',email:'demo@example.test',access:'active',managedHubs:['pune']}
    const hubs = [{_id:'pune',name:'Pune Hub',active:true},{_id:'mumbai',name:'Mumbai Hub',active:true}]
    cy.intercept('GET','**/api/ops/admin/accounts?*',{body:{items:[manager],total:1,limit:12}})
    cy.intercept('GET','**/api/ops/admin/hubs?*',{body:{items:hubs,total:2,limit:100}})
    cy.intercept('POST','**/api/ops/admin/accounts/manager',{body:{}}).as('saveManager')
    cy.visit('/admin/managers')
    cy.contains('button','Edit').click()
    cy.contains('label','Pune Hub').find('input').should('be.checked')
    cy.contains('label','Mumbai Hub').find('input').check()
    cy.contains('2 hubs selected').should('be.visible')
    cy.contains('button','Save account').click()
    cy.wait('@saveManager').its('request.body.managedHubs').should('deep.equal',['pune','mumbai'])
  })
  it('uses the open inbox response for both the bell and read state', () => {
    const note = { _id: 'record', title: 'Shipment confirmed', message: 'Your shipment is confirmed.',
      type: 'confirmed', orderID: 'synthetic-order', createdAt: '2026-01-01T00:00:00Z' }
    let read = false
    cy.intercept('GET', '**/api/user/session', {
      body: { user: { role: 'user', userid: 'fixture', email: 'customer@example.test' },
        expiresAt: new Date(Date.now() + 60_000).toISOString() }
    })
    cy.intercept('POST', '**/api/graphql', { body: { data: { getOrdersByUser: [] } } })
    cy.intercept('GET', '**/api/notifications/unread', { body: { unread: 0 } })
    cy.intercept('GET', '**/api/notifications?*', (req) => req.reply({
      items: [{ ...note, ...(read ? { readAt: note.createdAt } : {}) }], unread: read ? 0 : 1, more: false
    }))
    cy.intercept('POST', '**/api/notifications/record/read', (req) => {
      read = true
      req.reply({ unread: 0 })
    })
    cy.visit('/dashboard')
    cy.get('[aria-label="Notifications (0 unread)"]').click()
    cy.get('[aria-label="Notifications (1 unread)"]').should('exist')
    cy.contains('button', /^Mark as read$/).click()
    cy.get('[aria-label="Notifications (0 unread)"]').should('exist')
    cy.get('li[data-unread="false"]').contains('Shipment confirmed')
  })

})
