try {
    const { start } = await import('./server.js')
    await start()
} catch (error) {
    console.error(error.code === 'LP_CONFIGURATION' ? error.message : 'LogisticPro API startup failed')
    process.exitCode = 1
}
