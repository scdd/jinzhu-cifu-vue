local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/one.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local ports = m.ioport.ports
local function field(p,f) return ports[p].fields[f] end
local function press(p,f) local x=field(p,f); if x then x:set_value(1) end end
local function release(p,f) local x=field(p,f); if x then x:set_value(0) end end
local fr=0
local fh=io.open(path..".lamp","w")
emu.register_frame_done(function()
  fr=fr+1
  if fr==180 then press(":P3","Coin In (投币)") end
  if fr==184 then release(":P3","Coin In (投币)") end
  if fr==200 then press(":P3","Coin In (投币)") end
  if fr==204 then release(":P3","Coin In (投币)") end
  if fr==230 then press(":KEYS1","Bet 1") end
  if fr==236 then release(":KEYS1","Bet 1") end
  if fr==260 then press(":KEYS2","Start (开始)") end
  if fr==264 then release(":KEYS2","Start (开始)") end
  if fr>260 and fr%20==0 then
    local b1=idata:read_u8(0x55); local b2=idata:read_u8(0x52); local b3=idata:read_u8(0x53)
    local s1=idata:read_u8(0x04); local s2=idata:read_u8(0x05)
    local d1=xdata:read_u8(0x56); local d2=xdata:read_u8(0x57)
    out:write(string.format("%d cell=%d code=%02X gear=%d score=%04X disp=%02X %02X\n", fr, b1, b2, b3, s1*256+s2, d1, d2))
    out:flush()
  end
  if fr>900 then out:close(); m:exit() end
end)
