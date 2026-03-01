const fse = require('fs-extra')
const rootPath = require('app-root-path')
const { interception, screenshot } = require('../browserObj')
const logger = require('../utils/logger')
const { sensitize } = require('../utils/str')
const { downloadVideo } = require('./downloadVideo')

module.exports.login = async (browserInstance) => {
  const email = process.env.EMAIL
  const password = process.env.PASSWORD
  console.log('Login using EMAIL.....', email)
  const browser = await browserInstance
  const page = await browser.newPage()
  await page.goto('https://vueschool.io/login', { waitUntil: 'networkidle0' }) // wait until page load
  await page.waitForSelector('input[placeholder="Enter email address"]', { timeout: 15000 })
  await page.type('input[placeholder="Enter email address"]', email)
  await page.type('input[placeholder="Enter your password"]', password)
  // await screenshot(page, '1 LoginPage')

  // // click and wait for navigation
  await Promise.all([
    page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Sign In'))
      if (btn) btn.click()
    }),
    page.waitForNavigation({ waitUntil: 'networkidle0' }),
  ])

  await page.close()
  console.log('Login success!')
}

module.exports.scrapeCourseJson = async (
  browserInstance,
  courseURL = 'https://vueschool.io/courses'
) => {
  let browser = await browserInstance
  const page = await interception(await browser.newPage())
  page.setDefaultNavigationTimeout(0)

  // Navigate to some website e.g Our Code World
  await page.goto(courseURL, { waitUntil: 'networkidle0' })

  const allCourses = await page.evaluate(() =>
    [...document.querySelectorAll('h3')].map((h3) => {
      return {
        src: h3.closest('a').href,
        title: h3?.textContent?.replaceAll('\n', ''),
        test: h3?.querySelector('div.inline-block')?.innerText,
      }
    })
  )

  // const allCourses = await page.$$eval('h3', (_h3s) => {
  //   return [..._h3s].map((h3) => {
  //     return {
  //       src: h3.closest('a').href,
  //       title: h3?.textContent?.replaceAll('\n', ''),
  //       courseType: h3?.querySelector('div.inline-block')?.innerText || '',
  //     }
  //   })
  // })

  console.log('pageScraper.js::[57] ', allCourses[1])

  await fse.outputFile(
    `${rootPath}/all-courses-list.json`,
    JSON.stringify(allCourses, null, 2)
  )

  // await fse.writeJson(`${rootPath}/all-courses-list.json`, allCourses)
  await page.close()
  return allCourses
}

module.exports.scrapeCourseMetaData = async function (
  browserInstance,
  courses
) {
  let browser
  console.log(new Date(), 'loading browser...')
  try {
    browser = await browserInstance
    const page = await interception(await browser.newPage())
    page.setDefaultNavigationTimeout(0)

    console.log(new Date(), 'browser, Page loaded')

    let scrapedCourses = []
    for (const courseURL of courses) {
      const courseContent = await this.courseScraper(page, courseURL, browser)
      // logger.info(courseContent.title)

      await fse.outputFile(
        `${rootPath}/courses-json/${courseContent?.title}.json`,
        JSON.stringify(courseContent, null, 2)
      )
      // logger.info(courseContent)
      scrapedCourses.push(courseContent)
      logger.info(`Meta-Data Scraped:: ${courseContent?.title}`)
    }

    logger.info(`Meta-Data stored at: "./courses-json" `)

    await page.close()
    return scrapedCourses
  } catch (error) {
    console.log('Error:::', error)
    logger.error(`${error.toString()}`)
  }
}

module.exports.courseScraper = async function courseScraper(
  page,
  courseURL,
  browser
) {
  const quality = process.env.VIDEO_QUALITY || '360p'

  // await page.goto(courseURL, { waitUntil: 'networkidle0' })
  logger.info(`Navigating to ${courseURL}...`)
  await page.goto(courseURL, { waitUntil: 'networkidle0' })
  await page.waitForSelector('h1', { timeout: 15000 })
  const courseTitle = await page.$eval('h1', (h1) => h1?.textContent?.trim())

  const chapters = await page.evaluate(() => {
    // Chapters are buttons containing h2 elements, with lesson links in the next sibling
    const chapterButtons = [...document.querySelectorAll('button')].filter(btn => {
      const h2 = btn.querySelector('h2')
      return h2 && btn.nextElementSibling && btn.nextElementSibling.querySelector('a[href*="/lessons/"]')
    })

    return chapterButtons.map(btn => {
      const chapterTitle = btn.querySelector('h2')?.textContent?.trim()
      const videoContainer = btn.nextElementSibling
      const videos = [...(videoContainer?.querySelectorAll('a[href*="/lessons/"]') || [])].map(a => {
        // Structure: a > div[icon, span.title, span.FREE] + span.duration
        const firstDiv = a.querySelector(':scope > div')
        const titleSpan = firstDiv?.querySelector(':scope > span')
        const title = titleSpan?.textContent?.trim() || a.textContent?.replace(/FREE/g, '').replace(/\d+:\d+/g, '').trim()
        return {
          title: title,
          src: a.href,
        }
      })
      return { title: chapterTitle, videos }
    })
  })

  const courseJson = {
    title: sensitize(courseTitle),
    chapters: [],
  }

  for (const [chapterIdx, _chapter] of chapters?.entries()) {
    const chapter = {
      title: _chapter?.title,
      videos: [],
    }

    for (const [videoIdx, video] of _chapter?.videos?.entries()) {
      try {
        console.log(
          'Found video::',
          `Course-> ${courseTitle}, Vid: ${video?.title}`
        )

        const variants = await this.videoVariantsScrap(page, video?.src)

        // Find the best video URL: prefer progressive with matching quality, fallback to HLS
        const progressiveMatch = variants?.find((item) => item?.quality === quality)
        const hlsMatch = variants?.find((item) => item?.type === 'hls')
        const videoUrl = progressiveMatch?.url || hlsMatch?.url || variants?.[0]?.url
        const videoType = progressiveMatch ? 'progressive' : (hlsMatch ? 'hls' : 'unknown')

        // // Download video on by one
        await downloadVideo({
          videoUrl,
          videoType,
          courseTitle: courseTitle,
          chapterTitle: _chapter?.title,
          videoTitle: video?.title,
          chapterIdx,
          videoIdx,
          quality,
        })

        chapter.videos.push({
          title: video?.title,
          src: video?.src,
          variants: variants,
        })
      } catch (err) {
        console.log('Error:::', video?.title, err)
        logger.error(`Course-> ${courseTitle} -> ${video?.title}`)
        chapter.videos.push({
          title: video?.title,
          src: video?.src,
          err: err,
          variants: null,
        })
      }
    }

    courseJson.chapters.push(chapter)
  }

  // logger.info(courseJson)
  return courseJson
}

module.exports.videoVariantsScrap = async (page, _url, info) => {
  await page.goto(_url, { waitUntil: ['networkidle0', 'domcontentloaded'] }) // wait until page load

  // Detect video player type from iframes
  const iframeSrcs = await page.evaluate(() => {
    return [...document.querySelectorAll('iframe')].map(f => f.src).filter(Boolean)
  })

  const vimeoIframe = iframeSrcs.find(src => src.includes('vimeo'))
  const gumletIframe = iframeSrcs.find(src => src.includes('gumlet'))

  if (vimeoIframe) {
    return await this.extractVimeoVariants(page)
  } else if (gumletIframe) {
    return await this.extractGumletVariants(page, gumletIframe)
  }

  console.log('scraper.js:: No supported video player found at', _url, 'iframes:', iframeSrcs)
  return []
}

module.exports.extractVimeoVariants = async (page) => {
  const elementHandle = await page.$('iframe[src*="vimeo"]')
  if (!elementHandle) return []

  let iFrameContent = await elementHandle.contentFrame()
  try {
    const variants = await iFrameContent.evaluate(() => {
      const config = window.playerConfig
      if (!config) return null
      const files = config?.request?.files
      const result = []

      if (files?.progressive?.length) {
        for (const p of files.progressive) {
          result.push({ quality: p.quality, url: p.url, type: 'progressive', width: p.width, height: p.height })
        }
      }

      const hlsCdns = files?.hls?.cdns || {}
      const hlsCdn = Object.values(hlsCdns)?.[0]
      if (hlsCdn?.url) {
        result.push({ quality: 'hls', url: hlsCdn.url, type: 'hls' })
      }

      return result
    })
    return variants || []
  } catch (error) {
    console.log('scraper.js:: Vimeo extract error:', error.message)
    return []
  }
}

module.exports.extractGumletVariants = async (page, gumletUrl) => {
  try {
    // Gumlet embeds schema.org JSON-LD with the HLS contentUrl
    const elementHandle = await page.$('iframe[src*="gumlet"]')
    if (!elementHandle) return []

    const iFrameContent = await elementHandle.contentFrame()
    const variants = await iFrameContent.evaluate(() => {
      const schemaScript = document.querySelector('script[type="application/ld+json"]')
      if (!schemaScript) return null
      try {
        const schema = JSON.parse(schemaScript.textContent)
        const result = []
        if (schema.contentUrl) {
          result.push({ quality: 'hls', url: schema.contentUrl, type: 'hls' })
        }
        return result
      } catch (e) {
        return null
      }
    })
    return variants || []
  } catch (error) {
    console.log('scraper.js:: Gumlet extract error:', error.message)
    return []
  }
}
